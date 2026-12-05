import { createAdapter } from '@socket.io/redis-adapter'
import type { Server as HTTPServer } from 'http'
import type { Server as SocketIOServerType } from 'socket.io'
import { Server as SocketIOServer } from 'socket.io'
import { getGameConfig } from './lib/arcade/game-config-helpers'
import { getRoomActivePlayers, getRoomPlayerIds } from './lib/arcade/player-manager'
import { createRoom, getRoomById } from './lib/arcade/room-manager'
import { getRoomMembers, getUserRooms, setMemberOnline } from './lib/arcade/room-membership'
import {
  applyGameMove,
  createArcadeSession,
  deleteArcadeSession,
  getArcadeSession,
  getArcadeSessionByRoom,
  getGameStateFromSession,
  setGameStateInNamespace,
  updateSessionActivePlayers,
  updateSessionActivity,
} from './lib/arcade/session-manager'
import { arcadeActor } from './lib/arcade/socket-actor'
import type { GameMove } from './lib/arcade/validation/types'
import { type GameName, getValidator } from './lib/arcade/validators'
import { registerClassroomChannels } from './lib/classroom/classroom-room-access'
import {
  isKidScreenOnceAdmitted,
  isMemberOnceAdmitted,
  registerObserveSession,
  registerPracticeStateRelay,
  registerSessionBroadcasts,
  registerSessionControls,
  registerSessionRoomJoins,
  sessionPlayerOf,
} from './lib/classroom/session-room-access'
import { registerViewerChannels } from './lib/classroom/viewer-channels'
import { registerSessionReportJoin } from './lib/curriculum/session-report-access'
import { registerSessionReportPush } from './lib/curriculum/session-report-server'
import { socketConnections, socketConnectionsTotal } from './lib/metrics'
import { createRedisClient } from './lib/redis'
import {
  isPhoneOf,
  isViewerOf,
  mayJoinAsPhone,
  REMOTE_CAMERA_REFUSAL,
  subscribeDecision,
  subscribeNeedsAdminCheck,
} from './lib/remote-camera/camera-room-access'
import {
  adoptRemoteCameraSession,
  getRemoteCameraSession,
  markPhoneConnected,
  markPhoneDisconnected,
  renewRemoteCameraSessionOnFrame,
  touchRemoteCameraSession,
} from './lib/remote-camera/session-manager'
import { incrementShareViewCount } from './lib/session-share'
import { resolveSocketViewer } from './lib/socket-identity'
import { socketViewerId } from './lib/socket-viewer'
import { isAdminViewer, mayUseTask } from './lib/task-socket-access'
import { frameColumnFields } from './lib/vision/frameColumns'
import { type PracticeStateInput, type VisionFrame, VisionRecorder } from './lib/vision/recording'

// Throttle map for DVR buffer info emissions (sessionId -> last emit timestamp)
const lastDvrBufferInfoEmit = new Map<string, number>()

// Server-side mismatch timers for matching game (keyed by roomId or solo-userId)
const activeMismatchTimers = new Map<string, ReturnType<typeof setTimeout>>()

import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import * as awarenessProtocol from 'y-protocols/awareness'
import * as syncProtocol from 'y-protocols/sync'
// Yjs server-side imports
import * as Y from 'yjs'

// Use globalThis to store socket.io instance to avoid module isolation issues
// This ensures the same instance is accessible across dynamic imports
declare global {
  var __socketIO: SocketIOServerType | undefined
  var __yjsRooms: Map<string, any> | undefined // Map<roomId, RoomState>
}

/**
 * Get the socket.io server instance
 * Returns null if not initialized
 */
export function getSocketIO(): SocketIOServerType | null {
  return globalThis.__socketIO || null
}

/**
 * Initialize Yjs WebSocket server for real-time collaboration
 * Server-authoritative approach - maintains Y.Doc per arcade room, handles sync protocol
 *
 * IMPORTANT: Yjs rooms map 1:1 with arcade rooms (roomId === arcade room ID)
 */
function initializeYjsServer(io: SocketIOServerType) {
  // Room state storage (keyed by arcade room ID)
  interface RoomState {
    doc: Y.Doc
    awareness: awarenessProtocol.Awareness
    connections: Set<string> // Socket IDs
  }

  const rooms = new Map<string, RoomState>() // Map<arcadeRoomId, RoomState>
  const socketToRoom = new Map<string, string>() // Map<socketId, roomId>

  // Store rooms globally for persistence access
  globalThis.__yjsRooms = rooms

  function getOrCreateRoom(roomName: string): RoomState {
    if (!rooms.has(roomName)) {
      const doc = new Y.Doc()
      const awareness = new awarenessProtocol.Awareness(doc)

      // Broadcast document updates to all clients via Socket.IO
      doc.on('update', (update: Uint8Array, origin: any) => {
        // Origin is the socket ID that sent the update, don't echo back to sender
        const encoder = encoding.createEncoder()
        encoding.writeVarUint(encoder, 0) // messageSync
        syncProtocol.writeUpdate(encoder, update)
        const message = encoding.toUint8Array(encoder)

        // Broadcast to all sockets in this room except origin
        io.to(`yjs:${roomName}`)
          .except(origin as string)
          .emit('yjs-update', Array.from(message))
      })

      // Broadcast awareness updates to all clients via Socket.IO
      awareness.on('update', ({ added, updated, removed }: any, origin: any) => {
        const changedClients = added.concat(updated).concat(removed)
        const encoder = encoding.createEncoder()
        encoding.writeVarUint(encoder, 1) // messageAwareness
        encoding.writeVarUint8Array(
          encoder,
          awarenessProtocol.encodeAwarenessUpdate(awareness, changedClients)
        )
        const message = encoding.toUint8Array(encoder)

        // Broadcast to all sockets in this room except origin
        io.to(`yjs:${roomName}`)
          .except(origin as string)
          .emit('yjs-awareness', Array.from(message))
      })

      const roomState: RoomState = {
        doc,
        awareness,
        connections: new Set(),
      }
      rooms.set(roomName, roomState)
      console.log(`✅ Created Y.Doc for room: ${roomName}`)

      // Load persisted state asynchronously (don't block connection)
      void loadPersistedYjsState(roomName).catch((err) => {
        console.error(`Failed to load persisted state for room ${roomName}:`, err)
      })
    }
    return rooms.get(roomName)!
  }

  // Handle Yjs connections via Socket.IO
  io.on('connection', (socket) => {
    // Join Yjs room
    socket.on('yjs-join', async (roomId: string) => {
      const room = getOrCreateRoom(roomId)

      // Join Socket.IO room
      await socket.join(`yjs:${roomId}`)
      room.connections.add(socket.id)
      socketToRoom.set(socket.id, roomId)

      console.log(`🔗 Client connected to Yjs room: ${roomId} (${room.connections.size} clients)`)

      // Send initial sync (SyncStep1)
      const encoder = encoding.createEncoder()
      encoding.writeVarUint(encoder, 0) // messageSync
      syncProtocol.writeSyncStep1(encoder, room.doc)
      socket.emit('yjs-sync', Array.from(encoding.toUint8Array(encoder)))

      // Send current awareness state
      const awarenessStates = room.awareness.getStates()
      if (awarenessStates.size > 0) {
        const awarenessEncoder = encoding.createEncoder()
        encoding.writeVarUint(awarenessEncoder, 1) // messageAwareness
        encoding.writeVarUint8Array(
          awarenessEncoder,
          awarenessProtocol.encodeAwarenessUpdate(
            room.awareness,
            Array.from(awarenessStates.keys())
          )
        )
        socket.emit('yjs-awareness', Array.from(encoding.toUint8Array(awarenessEncoder)))
      }
    })

    // Handle Yjs sync messages
    socket.on('yjs-update', (data: number[]) => {
      const roomId = socketToRoom.get(socket.id)
      if (!roomId) return

      const room = rooms.get(roomId)
      if (!room) return

      const uint8Data = new Uint8Array(data)
      const decoder = decoding.createDecoder(uint8Data)
      const messageType = decoding.readVarUint(decoder)

      if (messageType === 0) {
        // Sync protocol
        const encoder = encoding.createEncoder()
        encoding.writeVarUint(encoder, 0)
        syncProtocol.readSyncMessage(decoder, encoder, room.doc, socket.id)

        // Send response if there's content
        if (encoding.length(encoder) > 1) {
          socket.emit('yjs-sync', Array.from(encoding.toUint8Array(encoder)))
        }
      }
    })

    // Handle awareness updates
    socket.on('yjs-awareness', (data: number[]) => {
      const roomId = socketToRoom.get(socket.id)
      if (!roomId) return

      const room = rooms.get(roomId)
      if (!room) return

      const uint8Data = new Uint8Array(data)
      const decoder = decoding.createDecoder(uint8Data)
      const messageType = decoding.readVarUint(decoder)

      if (messageType === 1) {
        awarenessProtocol.applyAwarenessUpdate(
          room.awareness,
          decoding.readVarUint8Array(decoder),
          socket.id
        )
      }
    })

    // Cleanup on disconnect
    socket.on('disconnect', () => {
      const roomId = socketToRoom.get(socket.id)
      if (roomId) {
        const room = rooms.get(roomId)
        if (room) {
          room.connections.delete(socket.id)
          console.log(
            `🔌 Client disconnected from Yjs room: ${roomId} (${room.connections.size} remain)`
          )

          // Clean up empty rooms after grace period
          if (room.connections.size === 0) {
            setTimeout(() => {
              if (room.connections.size === 0) {
                room.awareness.destroy()
                room.doc.destroy()
                rooms.delete(roomId)
                console.log(`🗑️  Cleaned up room: ${roomId}`)
              }
            }, 30000)
          }
        }
        socketToRoom.delete(socket.id)
      }
    })
  })

  console.log('✅ Yjs over Socket.IO initialized')

  // Periodic persistence: sync Y.Doc state to arcade_sessions every 30 seconds
  setInterval(() => {
    persistAllYjsRooms().catch((error) => {
      console.error('Error in periodic Yjs persistence:', error)
    })
  }, 30000)
}

/**
 * Get Y.Doc for a specific room (for persistence)
 * Returns null if room doesn't exist
 */
export function getYjsDoc(roomId: string): Y.Doc | null {
  const rooms = globalThis.__yjsRooms
  if (!rooms) return null

  const room = rooms.get(roomId)
  return room ? room.doc : null
}

/**
 * Load persisted cells into a Y.Doc
 * Should be called when creating a new room that has persisted state
 */
export async function loadPersistedYjsState(roomId: string): Promise<void> {
  const { extractCellsFromDoc, populateDocWithCells } = await import('./lib/arcade/yjs-persistence')

  const doc = getYjsDoc(roomId)
  if (!doc) return

  // Get the arcade session for this room
  const session = await getArcadeSessionByRoom(roomId)
  if (!session) return

  const gameState = session.gameState as any
  if (gameState.cells && Array.isArray(gameState.cells)) {
    console.log(`📥 Loading ${gameState.cells.length} persisted cells for room: ${roomId}`)
    populateDocWithCells(doc, gameState.cells)
  }
}

/**
 * Persist Y.Doc cells for a specific room to arcade_sessions
 */
export async function persistYjsRoom(roomId: string): Promise<void> {
  try {
    const { extractCellsFromDoc } = await import('./lib/arcade/yjs-persistence')
    const { db, schema } = await import('@/db')
    const { eq } = await import('drizzle-orm')

    const doc = getYjsDoc(roomId)
    if (!doc) return

    const session = await getArcadeSessionByRoom(roomId)
    if (!session) return

    // Extract cells from Y.Doc
    const cells = extractCellsFromDoc(doc, 'cells')

    // Update the gameState with current cells
    const currentState = session.gameState as Record<string, any>
    const updatedGameState = {
      ...currentState,
      cells,
    }

    // Save to database
    await db
      .update(schema.arcadeSessions)
      .set({
        gameState: updatedGameState as any,
        lastActivityAt: new Date(),
      })
      .where(eq(schema.arcadeSessions.roomId, roomId))
  } catch (error) {
    console.error(`Error persisting Yjs room ${roomId}:`, error)
  }
}

/**
 * Persist all active Yjs rooms
 */
export async function persistAllYjsRooms(): Promise<void> {
  const rooms = globalThis.__yjsRooms
  if (!rooms || rooms.size === 0) return

  const roomIds = Array.from(rooms.keys())
  for (const roomId of roomIds) {
    // Only persist rooms with active connections
    const room = rooms.get(roomId)
    if (room && room.connections.size > 0) {
      await persistYjsRoom(roomId)
    }
  }
}

export function initializeSocketServer(httpServer: HTTPServer) {
  const io = new SocketIOServer(httpServer, {
    path: '/api/socket',
    cors: {
      origin: process.env.NEXT_PUBLIC_URL || 'http://localhost:3000',
      credentials: true,
    },
  })

  // Set up Redis adapter for cross-instance Socket.IO broadcasts (production only)
  // In dev without Redis, Socket.IO works normally on single instance
  const pubClient = createRedisClient()
  if (pubClient) {
    const subClient = pubClient.duplicate()
    io.adapter(createAdapter(pubClient, subClient))
    console.log('[Socket.IO] Redis adapter configured for cross-instance communication')
  } else {
    console.log('[Socket.IO] No Redis available, using default in-memory adapter (single instance)')
  }

  // Yjs collaborative editing — disabled until implementation is complete.
  // Was registering extra connection handlers + a 30s setInterval on every socket,
  // and leaking Y.Doc event listeners on room creation. Enable with ENABLE_YJS=true.
  if (process.env.ENABLE_YJS === 'true') {
    initializeYjsServer(io)
  }

  // Who each connection is, verified from the handshake's cookies (every
  // reconnect is a new handshake, so it is re-derived). Never rejects: a
  // connection with no identity is anonymous (share links, remote-camera
  // phones). Handlers read `socket.data.viewer` and ignore payload ids.
  io.use((socket, next) => {
    const encrypted = Boolean(
      (socket.request.socket as { encrypted?: boolean } | undefined)?.encrypted
    )
    resolveSocketViewer(socket.request.headers, { encrypted })
      .then((viewer) => {
        socket.data.viewer = viewer
      })
      .catch((error) => {
        console.error('[Socket.IO] viewer resolution failed', error)
        socket.data.viewer = { kind: 'anonymous' }
      })
      .finally(() => next())
  })

  io.on('connection', (socket) => {
    // Track Socket.IO connection metrics
    socketConnections.inc()
    socketConnectionsTotal.inc()

    // Join arcade session room: as the verified viewer (a payload `userId`
    // is ignored), and a room's game channel only as a member of the room
    socket.on(
      'join-arcade-session',
      async ({ roomId }: { userId?: string; roomId?: string } = {}) => {
        const actor = await arcadeActor(socket, roomId)
        if (!actor.ok) {
          socket.emit('session-error', { error: actor.error })
          return
        }
        const userId = actor.userId
        socket.join(`arcade:${userId}`)

        // If this session is part of a room, also join the game room for multi-user sync
        if (roomId) {
          socket.join(`game:${roomId}`)
        }

        // Send current session state if exists
        // For room-based games, look up shared room session
        try {
          let session = roomId
            ? await getArcadeSessionByRoom(roomId)
            : await getArcadeSession(userId)

          // Get the room to determine the CURRENT game type
          const room = roomId ? await getRoomById(roomId) : null
          const currentGameName = room?.gameName as GameName | null

          // If no session exists for this room, create one in setup phase
          // This allows users to send SET_CONFIG moves before starting the game
          if (!session && roomId && room && currentGameName) {
            // Fetch all active player IDs from room members (respects isActive flag)
            let roomPlayerIds = await getRoomPlayerIds(roomId)

            // PRACTICE MODE FIX: If no players found in database but we have a userId,
            // use the userId as a fallback player. This handles practice sessions where
            // the student isn't in the players table.
            if (roomPlayerIds.length === 0 && userId) {
              roomPlayerIds = [userId]
            }

            // Get initial state from the correct validator based on game type
            const validator = await getValidator(currentGameName)

            // Get game-specific config from database (type-safe)
            const gameConfig = await getGameConfig(roomId, currentGameName)

            let initialState: Record<string, unknown>
            let usedPracticeBreakInit = false

            // Check if this is a practice break that should skip setup phase
            const typedConfig = gameConfig as Record<string, unknown> | undefined
            if (
              typedConfig?.skipSetupPhase &&
              validator.getInitialStateForPracticeBreak &&
              roomPlayerIds.length > 0
            ) {
              // Server-side auto-start: create session directly in playing/display phase
              const practiceBreakOptions: Record<string, unknown> = {
                maxDurationMinutes: (typedConfig.maxDurationMinutes as number) ?? 5,
                playerId: roomPlayerIds[0],
                playerName: (typedConfig.playerName as string) ?? 'Player',
                userId,
              }
              // Pass additional players (co-play observers) if provided
              if (
                Array.isArray(typedConfig.additionalPlayers) &&
                typedConfig.additionalPlayers.length > 0
              ) {
                practiceBreakOptions.additionalPlayers = typedConfig.additionalPlayers
              }
              initialState = (await validator.getInitialStateForPracticeBreak(
                gameConfig,
                practiceBreakOptions as any
              )) as Record<string, unknown>
              usedPracticeBreakInit = true
            } else {
              initialState = validator.getInitialState(gameConfig) as Record<string, unknown>
            }

            // CRITICAL: Update the game state's activePlayers and currentPlayer
            // The initialState from validator has empty activePlayers, so we need to
            // set them before creating the session. Without this, moves will fail
            // with "playerId is required" errors.
            // Skip this when getInitialStateForPracticeBreak already set up players
            // (it initializes activePlayers, currentPlayer, and playerMetadata itself)
            if (!usedPracticeBreakInit && roomPlayerIds.length > 0) {
              initialState.activePlayers = roomPlayerIds
              initialState.currentPlayer = roomPlayerIds[0]
              // Also initialize playerMetadata for the players
              const existingMetadata =
                (initialState.playerMetadata as Record<string, unknown>) || {}
              for (const playerId of roomPlayerIds) {
                if (!existingMetadata[playerId]) {
                  existingMetadata[playerId] = {
                    id: playerId,
                    name: 'Player',
                    emoji: '🎮',
                    userId: playerId,
                  }
                }
              }
              initialState.playerMetadata = existingMetadata
            }

            session = await createArcadeSession({
              userId,
              gameName: currentGameName,
              gameUrl: '/arcade',
              initialState,
              activePlayers: roomPlayerIds, // Include all room members' active players
              roomId: room.id,
            })
          }

          if (session && currentGameName) {
            // Extract the game-specific state from the namespaced storage
            let gameStateForClient = getGameStateFromSession(session, currentGameName)
            const validator = await getValidator(currentGameName)
            const gameConfig = await getGameConfig(roomId!, currentGameName)
            let needsUpdate = false

            // CRITICAL: Always update session.currentGame to match room.gameName
            // This ensures moves are processed for the correct game
            if (session.currentGame !== currentGameName) {
              console.log(
                `[SocketServer] Game mismatch: session.currentGame='${session.currentGame}' but room.gameName='${currentGameName}'. Updating session.`
              )
              needsUpdate = true
            }

            // If no state exists for the current game (e.g., game was just switched),
            // initialize it now
            if (gameStateForClient === undefined) {
              gameStateForClient = validator.getInitialState(gameConfig)
              needsUpdate = true
            } else if (validator.stateSchema) {
              // Validate state against schema if validator provides one
              const parseResult = validator.stateSchema.safeParse(gameStateForClient)
              if (!parseResult.success) {
                console.warn(
                  `[SocketServer] INVALID_STATE: State for ${currentGameName} failed schema validation, reinitializing.`,
                  {
                    roomId,
                    issues: parseResult.error.issues.slice(0, 5), // Log first 5 issues
                  }
                )
                gameStateForClient = validator.getInitialState(gameConfig)
                needsUpdate = true
              } else {
                // Use the parsed (and potentially coerced) state
                gameStateForClient = parseResult.data
              }
            }

            // Update session with new/fixed namespaced state if needed
            if (needsUpdate) {
              const { db, schema } = await import('@/db')
              const { eq } = await import('drizzle-orm')
              const updatedNamespacedState = setGameStateInNamespace(
                session.gameState,
                currentGameName,
                gameStateForClient
              )
              await db
                .update(schema.arcadeSessions)
                .set({
                  gameState: updatedNamespacedState as any,
                  currentGame: currentGameName, // Update currentGame to match
                  version: session.version + 1,
                })
                .where(eq(schema.arcadeSessions.roomId, session.roomId))

              session.version += 1
            }

            socket.emit('session-state', {
              gameState: gameStateForClient, // Send only the current game's state
              currentGame: currentGameName, // Use room's game, not session's (might be stale)
              gameUrl: session.gameUrl,
              activePlayers: session.activePlayers,
              version: session.version,
            })
          } else if (session) {
            // No room context, send as-is (legacy solo game support)
            socket.emit('session-state', {
              gameState: session.gameState,
              currentGame: session.currentGame,
              gameUrl: session.gameUrl,
              activePlayers: session.activePlayers,
              version: session.version,
            })
          } else {
            socket.emit('no-active-session')
          }
        } catch (error) {
          console.error('Error fetching session:', error)
          socket.emit('session-error', {
            error: error instanceof Error ? error.message : 'Failed to fetch session',
          })
        }
      }
    )

    // Handle game moves: made as the verified viewer (the payload's and the
    // move's `userId` are replaced by it), in a room only by a member
    socket.on('game-move', async (raw: { userId?: string; move: GameMove; roomId?: string }) => {
      const actor = await arcadeActor(socket, raw?.roomId)
      if (!actor.ok) {
        socket.emit('move-rejected', { error: actor.error, move: raw?.move })
        return
      }
      const userId = actor.userId
      const data = { roomId: raw.roomId, move: { ...raw.move, userId } as GameMove }
      try {
        // Special handling for START_GAME - create session if it doesn't exist
        if (data.move.type === 'START_GAME') {
          // For room-based games, check if room session exists
          const existingSession = data.roomId
            ? await getArcadeSessionByRoom(data.roomId)
            : await getArcadeSession(userId)

          if (!existingSession) {
            // activePlayers must be provided in the START_GAME move data
            const activePlayers = (data.move.data as any)?.activePlayers
            if (!activePlayers || activePlayers.length === 0) {
              socket.emit('move-rejected', {
                error: 'START_GAME requires at least one active player',
                move: data.move,
              })
              return
            }

            // Get initial state from validator (this code path is matching-game specific)
            const matchingValidator = await getValidator('matching')
            const initialState = matchingValidator.getInitialState({
              difficulty: 6,
              gameType: 'abacus-numeral',
              turnTimer: 30,
            })

            // Check if user is already in a room for this game
            const userRoomIds = await getUserRooms(userId)
            let room = null

            // Look for an existing active room for this game
            for (const roomId of userRoomIds) {
              const existingRoom = await getRoomById(roomId)
              if (
                existingRoom &&
                existingRoom.gameName === 'matching' &&
                existingRoom.status !== 'finished'
              ) {
                room = existingRoom
                break
              }
            }

            // If no suitable room exists, create a new one
            if (!room) {
              room = await createRoom({
                name: 'Auto-generated Room',
                createdBy: userId,
                creatorName: 'Player',
                gameName: 'matching' as GameName,
                gameConfig: {
                  difficulty: 6,
                  gameType: 'abacus-numeral',
                  turnTimer: 30,
                },
                ttlMinutes: 60,
              })
            }

            // Now create the session linked to the room
            await createArcadeSession({
              userId,
              gameName: 'matching',
              gameUrl: '/arcade', // Room-based sessions use /arcade
              initialState,
              activePlayers,
              roomId: room.id,
            })

            // Notify all connected clients about the new session
            const newSession = await getArcadeSession(userId)
            if (newSession) {
              // Extract game-specific state from namespaced storage
              const gameStateForClient = getGameStateFromSession(newSession, newSession.currentGame)
              io!.to(`arcade:${userId}`).emit('session-state', {
                gameState: gameStateForClient, // Send only the current game's state
                currentGame: newSession.currentGame,
                gameUrl: newSession.gameUrl,
                activePlayers: newSession.activePlayers,
                version: newSession.version,
              })
            }
          }
        }

        // Apply game move - use roomId for room-based games to access shared session
        const result = await applyGameMove(userId, data.move, data.roomId)

        if (result.success && result.session) {
          // Extract game-specific state from namespaced storage
          const gameName = result.session.currentGame
          const gameStateForClient = getGameStateFromSession(result.session, gameName)

          const moveAcceptedData = {
            gameState: gameStateForClient, // Send only the current game's state
            version: result.session.version,
            move: data.move,
          }

          // Broadcast to game room (all clients join game:${roomId}), or personal channel for solo sessions
          if (result.session.roomId) {
            io!.to(`game:${result.session.roomId}`).emit('move-accepted', moveAcceptedData)
          } else {
            io!.to(`arcade:${userId}`).emit('move-accepted', moveAcceptedData)
          }

          // Update activity timestamp
          await updateSessionActivity(userId)

          // Server-side mismatch timer for matching game
          // When a FLIP_CARD results in a mismatch, schedule CLEAR_MISMATCH server-side
          // to avoid client-server race conditions on multi-replica deployments
          const matchingState = gameStateForClient as Record<string, unknown> | undefined
          if (data.move.type === 'FLIP_CARD' && matchingState?.showMismatchFeedback) {
            const sessionKey = result.session.roomId || userId
            const existingTimer = activeMismatchTimers.get(sessionKey)
            if (existingTimer) clearTimeout(existingTimer)

            // Capture values for the async closure
            const capturedUserId = userId
            const capturedRoomId = data.roomId
            const capturedCurrentPlayer = matchingState.currentPlayer as string

            const timer = setTimeout(async () => {
              activeMismatchTimers.delete(sessionKey)
              try {
                const clearMove: GameMove = {
                  type: 'CLEAR_MISMATCH' as const,
                  playerId: capturedCurrentPlayer,
                  userId: capturedUserId,
                  timestamp: Date.now(),
                  data: {},
                }
                const clearResult = await applyGameMove(capturedUserId, clearMove, capturedRoomId)
                if (clearResult.success && clearResult.session) {
                  const clearGameState = getGameStateFromSession(
                    clearResult.session,
                    clearResult.session.currentGame!
                  )
                  const clearAccepted = {
                    gameState: clearGameState,
                    version: clearResult.session.version,
                    move: clearMove,
                  }
                  if (clearResult.session.roomId) {
                    io!
                      .to(`game:${clearResult.session.roomId}`)
                      .emit('move-accepted', clearAccepted)
                  } else {
                    io!.to(`arcade:${capturedUserId}`).emit('move-accepted', clearAccepted)
                  }
                }
              } catch (err) {
                console.error('[mismatch-timer] Failed to clear mismatch:', err)
              }
            }, 1500)
            activeMismatchTimers.set(sessionKey, timer)
          }
        } else {
          // Send rejection only to the requesting socket
          if (result.versionConflict) {
            console.warn(
              `[SocketServer] VERSION_CONFLICT_REJECTED room=${data.roomId} move=${data.move.type} user=${userId} socket=${socket.id}`
            )
          }
          socket.emit('move-rejected', {
            error: result.error,
            move: data.move,
            versionConflict: result.versionConflict,
          })
        }
      } catch (error) {
        console.error('Error processing move:', error)
        socket.emit('move-rejected', {
          error: error instanceof Error ? error.message : 'Server error processing move',
          move: data.move,
        })
      }
    })

    // Handle session exit
    socket.on('exit-arcade-session', async () => {
      const actor = await arcadeActor(socket)
      if (!actor.ok) {
        socket.emit('session-error', { error: actor.error })
        return
      }
      const userId = actor.userId
      try {
        await deleteArcadeSession(userId)
        io!.to(`arcade:${userId}`).emit('session-ended')
      } catch (error) {
        console.error('Error ending session:', error)
        socket.emit('session-error', {
          error: error instanceof Error ? error.message : 'Failed to end session',
        })
      }
    })

    // Keep-alive ping
    socket.on('ping-session', async () => {
      const userId = socketViewerId(socket)
      if (!userId) return
      try {
        await updateSessionActivity(userId)
        socket.emit('pong-session')
      } catch (error) {
        console.error('Error updating activity:', error)
      }
    })

    // Room: Join (a member of the room, as the verified viewer)
    socket.on('join-room', async ({ roomId }: { roomId: string; userId?: string }) => {
      const actor = await arcadeActor(socket, roomId)
      if (!actor.ok) {
        socket.emit('room-error', { error: actor.error })
        return
      }
      const userId = actor.userId
      try {
        // Join the socket room
        socket.join(`room:${roomId}`)

        // Mark member as online
        await setMemberOnline(roomId, userId, true)

        // Get room data
        const members = await getRoomMembers(roomId)
        const memberPlayers = await getRoomActivePlayers(roomId)

        // Convert memberPlayers Map to object for JSON serialization
        const memberPlayersObj: Record<string, any[]> = {}
        for (const [uid, players] of memberPlayers.entries()) {
          memberPlayersObj[uid] = players
        }

        // Update session's activePlayers if game hasn't started yet
        // This ensures new members' players are included in the session
        const roomPlayerIds = await getRoomPlayerIds(roomId)
        const sessionUpdated = await updateSessionActivePlayers(roomId, roomPlayerIds)

        if (sessionUpdated) {
          // Broadcast updated session state to all users in the game room
          const updatedSession = await getArcadeSessionByRoom(roomId)
          // Get the room's CURRENT game name (not the session's potentially stale one)
          const roomForJoinEvent = await getRoomById(roomId)
          const currentRoomGameForJoin = roomForJoinEvent?.gameName as string | undefined
          if (updatedSession && currentRoomGameForJoin) {
            // Extract game-specific state from namespaced storage using ROOM's game name
            const gameStateForClient = getGameStateFromSession(
              updatedSession,
              currentRoomGameForJoin
            )
            io!.to(`game:${roomId}`).emit('session-state', {
              gameState: gameStateForClient, // Send only the current game's state
              currentGame: currentRoomGameForJoin, // Use room's game, not session's
              gameUrl: updatedSession.gameUrl,
              activePlayers: updatedSession.activePlayers,
              version: updatedSession.version,
            })
          }
        }

        // Send current room state to the joining user
        socket.emit('room-joined', {
          roomId,
          members,
          memberPlayers: memberPlayersObj,
        })

        // Notify all other members in the room
        socket.to(`room:${roomId}`).emit('member-joined', {
          roomId,
          userId,
          members,
          memberPlayers: memberPlayersObj,
        })
      } catch (error) {
        console.error('Error joining room:', error)
        socket.emit('room-error', {
          error: error instanceof Error ? error.message : 'Failed to join room',
        })
      }
    })

    // The viewer's own user channel and their children's player channels,
    // by the verified viewer only (viewer-channels.ts)
    registerViewerChannels(socket)

    // Room: Leave
    socket.on('leave-room', async ({ roomId }: { roomId: string; userId?: string }) => {
      const userId = socketViewerId(socket)
      if (!userId) return
      try {
        // Leave the socket room
        socket.leave(`room:${roomId}`)

        // Mark member as offline
        await setMemberOnline(roomId, userId, false)

        // Get updated members
        const members = await getRoomMembers(roomId)
        const memberPlayers = await getRoomActivePlayers(roomId)

        // Convert memberPlayers Map to object
        const memberPlayersObj: Record<string, any[]> = {}
        for (const [uid, players] of memberPlayers.entries()) {
          memberPlayersObj[uid] = players
        }

        // Notify remaining members
        io!.to(`room:${roomId}`).emit('member-left', {
          roomId,
          userId,
          members,
          memberPlayers: memberPlayersObj,
        })
      } catch (error) {
        console.error('Error leaving room:', error)
      }
    })

    // Room: Players updated
    socket.on('players-updated', async ({ roomId }: { roomId: string; userId?: string }) => {
      const actor = await arcadeActor(socket, roomId)
      if (!actor.ok) {
        socket.emit('room-error', { error: actor.error })
        return
      }
      try {
        // Get updated player data
        const memberPlayers = await getRoomActivePlayers(roomId)

        // Convert memberPlayers Map to object
        const memberPlayersObj: Record<string, any[]> = {}
        for (const [uid, players] of memberPlayers.entries()) {
          memberPlayersObj[uid] = players
        }

        // Update session's activePlayers if game hasn't started yet
        const roomPlayerIds = await getRoomPlayerIds(roomId)
        const sessionUpdated = await updateSessionActivePlayers(roomId, roomPlayerIds)

        if (sessionUpdated) {
          // Broadcast updated session state to all users in the game room
          const updatedSession = await getArcadeSessionByRoom(roomId)
          // Get the room's CURRENT game name (not the session's potentially stale one)
          const roomForPlayersUpdate = await getRoomById(roomId)
          const currentRoomGameForPlayers = roomForPlayersUpdate?.gameName as string | undefined
          if (updatedSession && currentRoomGameForPlayers) {
            // Extract game-specific state from namespaced storage using ROOM's game name
            const gameStateForClient = getGameStateFromSession(
              updatedSession,
              currentRoomGameForPlayers
            )
            io!.to(`game:${roomId}`).emit('session-state', {
              gameState: gameStateForClient, // Send only the current game's state
              currentGame: currentRoomGameForPlayers, // Use room's game, not session's
              gameUrl: updatedSession.gameUrl,
              activePlayers: updatedSession.activePlayers,
              version: updatedSession.version,
            })
          }
        }

        // Broadcast to all members in the room (including sender)
        io!.to(`room:${roomId}`).emit('room-players-updated', {
          roomId,
          memberPlayers: memberPlayersObj,
        })
      } catch (error) {
        console.error('Error updating room players:', error)
        socket.emit('room-error', {
          error: error instanceof Error ? error.message : 'Failed to update players',
        })
      }
    })

    // Cursor position update (ephemeral, not persisted)
    // Used for showing other players' cursors in real-time games. Only from a
    // socket in the game room (joined as a member), stamped with its
    // verified viewer (a payload `userId` is ignored)
    socket.on(
      'cursor-update',
      ({
        roomId,
        playerId,
        cursorPosition,
        hoveredRegionId,
      }: {
        roomId: string
        playerId: string
        userId?: string // Ignored: the cursor's owner is the verified viewer
        cursorPosition: { x: number; y: number } | null // SVG coordinates, null when cursor leaves
        hoveredRegionId: string | null // Region being hovered (determined by sender's local hit-testing)
      }) => {
        const userId = socketViewerId(socket)
        if (!userId || !roomId || !socket.rooms.has(`game:${roomId}`)) return
        // Broadcast to all other sockets in the game room (exclude sender)
        socket.to(`game:${roomId}`).emit('cursor-update', {
          playerId,
          userId,
          cursorPosition,
          hoveredRegionId,
        })
      }
    )

    // Classroom and player channels, and the skill tutorial's relay through
    // the classroom channel: members only, by the verified viewer
    // (classroom-room-access.ts)
    registerClassroomChannels(socket, io!)

    // Session report: the gated room that receives `session-report` pushes
    // (Phase 4a; `observe` access or a share token, session-report-access.ts)
    registerSessionReportJoin(socket)

    // The live room `session:<id>` (practice-state, vision frames, controls)
    // is joined by `join-session` (the kid's screen, `observe`) and
    // `observe-session` below; the history list's estimate joins the stats
    // feed `session-stats:<id>` (`view`) by `subscribe-session-stats`. Both
    // are checked as the report room is (Phase 4c, session-room-access.ts).
    registerSessionRoomJoins(socket)

    // Session Observation: Start observing a practice session. Parents,
    // present teachers and share holders; one check for every join of the
    // live room, a share holder recorded view-only for that session
    // (Phase 4c, session-room-access.ts)
    registerObserveSession(socket, async ({ sessionId, observerId, shareToken, shared }) => {
      if (shared && shareToken) {
        await incrementShareViewCount(shareToken)
        console.log(
          `👁️ Shared observer joined session: ${sessionId} (token: ${shareToken.substring(0, 4)}...)`
        )
      } else {
        console.log(`👁️ Observer ${observerId} started watching session: ${sessionId}`)
      }

      // Send initial DVR buffer info if recording is active
      const recorder = VisionRecorder.getInstance()
      if (recorder.isRecording(sessionId)) {
        const bufferInfo = recorder.getDvrBufferInfo(sessionId)
        if (bufferInfo) {
          socket.emit('vision-buffer-info', {
            sessionId,
            ...bufferInfo,
          })
        }
      }

      // Notify the session that an observer (or a guest) joined
      socket
        .to(`session:${sessionId}`)
        .emit('observer-joined', shared ? { observerId: 'guest', isGuest: true } : { observerId })
    })

    // Session Observation: Stop observing a practice session
    socket.on('stop-observing', async ({ sessionId }: { sessionId: string }) => {
      try {
        await socket.leave(`session:${sessionId}`)
        console.log(`👁️ Observer stopped watching session: ${sessionId}`)
      } catch (error) {
        console.error('Error stopping session observation:', error)
      }
    })

    // Session Observation: Broadcast practice state (from student's client),
    // relayed only from the kid's admitted screen: to `session:<id>`, and its
    // parts and tries to the stats feed (Phase 4c, session-room-access.ts)
    const kindAnswerTextOf = (data: Record<string, unknown>): string => {
      const broadcast = data.broadcast as { answerText?: unknown } | undefined
      if (typeof broadcast?.answerText === 'string') return broadcast.answerText
      return typeof data.studentAnswer === 'string' ? data.studentAnswer : ''
    }
    registerPracticeStateRelay(socket, (data) => {
      // Forward practice state to VisionRecorder for metadata capture
      // Only processes if there's an active recording for this session
      const currentProblem = data.currentProblem as { terms: number[]; answer: number } | undefined
      if (currentProblem && 'terms' in currentProblem && 'answer' in currentProblem) {
        const practiceState: PracticeStateInput = {
          currentProblem,
          phase: data.phase as PracticeStateInput['phase'],
          // The kind's answer text (K5b); a kid tab on an older bundle sends only the top-level field
          answerText: kindAnswerTextOf(data),
          isCorrect: data.isCorrect as boolean | null,
        }
        VisionRecorder.getInstance().onPracticeState(data.sessionId, practiceState)
      }
    })

    // Session Observation: the kid's part transitions, flow state and
    // tutorial state, relayed only from the kid's admitted screen
    // (session-room-access.ts)
    registerSessionBroadcasts(socket)

    // Observer co-play readiness: relay to session channel
    // Track readiness per socket for disconnect cleanup
    const coPlayReadySessions = new Map<string, { observerId: string }>()

    // The observer is the socket's verified viewer, never the payload's
    // `observerId`: the kid's tab makes it a co-player (playerId and userId)
    // in the game break's room. Only an observer admitted to the session's
    // room may offer; a socket with no viewer is dropped.
    socket.on(
      'observer-coplay-ready',
      async (data: { sessionId: string; observerId?: string; player: unknown }) => {
        const observerId = socketViewerId(socket)
        if (!observerId || !data?.sessionId) return
        if (!(await isMemberOnceAdmitted(socket, data.sessionId))) {
          console.log(`[CoPlay] Offer dropped: session=${data.sessionId}, not an admitted observer`)
          return
        }
        console.log(`[CoPlay] Observer ready: session=${data.sessionId}, observer=${observerId}`)
        coPlayReadySessions.set(data.sessionId, { observerId })
        socket
          .to(`session:${data.sessionId}`)
          .emit('observer-coplay-ready', { ...data, observerId })
      }
    )

    // Only a socket that offered may withdraw its offer (decided after the
    // offer it sent before, which may be waiting on the observer's admission)
    socket.on('observer-coplay-leave', async (data: { sessionId: string; observerId?: string }) => {
      const observerId = socketViewerId(socket)
      if (!observerId || !data?.sessionId) return
      await isMemberOnceAdmitted(socket, data.sessionId)
      if (!coPlayReadySessions.has(data.sessionId)) return
      console.log(`[CoPlay] Observer leaving: session=${data.sessionId}, observer=${observerId}`)
      coPlayReadySessions.delete(data.sessionId)
      socket.to(`session:${data.sessionId}`).emit('observer-coplay-leave', { ...data, observerId })
    })

    // Session Observation: observers' controls (tutorial, abacus, pause,
    // resume). Only a socket admitted to `session:<id>` that is not a
    // view-only share holder may send them (Phase 4c, session-room-access.ts)
    registerSessionControls(socket, io!)

    // Session Observation: Broadcast vision frame from student's abacus camera
    socket.on(
      'vision-frame',
      async (data: {
        sessionId: string
        imageData: string
        detectedValue: number | null
        confidence: number
        timestamp: number
      }) => {
        // Only the kid's admitted screen sends frames (the phone's go through
        // remote-camera:* to that screen, which forwards them as its own)
        if (!(await isKidScreenOnceAdmitted(socket, String(data?.sessionId ?? '')))) return

        // Broadcast to all observers in the session channel
        socket.to(`session:${data.sessionId}`).emit('vision-frame', data)

        // Add frame to recording if active
        const recorder = VisionRecorder.getInstance()
        if (recorder.isRecording(data.sessionId)) {
          const frame: VisionFrame = {
            sessionId: data.sessionId,
            imageData: data.imageData,
            detectedValue: data.detectedValue,
            confidence: data.confidence,
            timestamp: data.timestamp,
          }
          const frameAdded = await recorder.addFrame(frame)

          // Emit DVR buffer info to observers (throttled to once per second)
          if (frameAdded) {
            const now = Date.now()
            const lastEmit = lastDvrBufferInfoEmit.get(data.sessionId) || 0
            const timeSinceLastEmit = now - lastEmit
            if (timeSinceLastEmit >= 1000) {
              const bufferInfo = recorder.getDvrBufferInfo(data.sessionId)
              if (bufferInfo) {
                lastDvrBufferInfoEmit.set(data.sessionId, now)
                socket.to(`session:${data.sessionId}`).emit('vision-buffer-info', {
                  sessionId: data.sessionId,
                  ...bufferInfo,
                })
              }
            }
          }
        }
      }
    )

    // Vision Recording: Start recording session (per-problem recording)
    // From the kid's admitted screen only; filed under the session's own
    // player, whatever player the payload names
    socket.on(
      'start-vision-recording',
      async ({ sessionId }: { sessionId: string; playerId?: string }) => {
        if (!(await isKidScreenOnceAdmitted(socket, String(sessionId ?? '')))) {
          console.log(`[Socket] start-vision-recording dropped for ${sessionId}: not admitted`)
          return
        }
        const playerId = sessionPlayerOf(socket, sessionId)
        if (!playerId) {
          socket.emit('vision-recording-error', { sessionId, error: 'Session player unknown' })
          return
        }
        console.log(
          `[Socket] Received start-vision-recording for session ${sessionId}, player ${playerId}`
        )
        try {
          const recorder = VisionRecorder.getInstance()

          // Set up callbacks for notifying observers when problem videos are ready
          recorder.setVideoReadyCallback((data) => {
            console.log(
              `📹 Problem ${data.problemNumber} video ready for session ${data.sessionId}`
            )
            io?.to(`session:${data.sessionId}`).emit('vision-problem-video-ready', data)
          })

          recorder.setVideoFailedCallback((data) => {
            console.log(
              `📹 Problem ${data.problemNumber} video failed for session ${data.sessionId}: ${data.error}`
            )
            io?.to(`session:${data.sessionId}`).emit('vision-problem-video-failed', data)
          })

          // Start the session (no directories created yet - those are per-problem)
          recorder.startSession(sessionId, playerId)
          console.log(`📹 Started vision recording session for ${sessionId}`)

          // Notify the session that recording started
          socket.emit('vision-recording-started', { sessionId })
          socket.to(`session:${sessionId}`).emit('vision-recording-started', { sessionId })
        } catch (error) {
          console.error('Error starting vision recording:', error)
          socket.emit('vision-recording-error', {
            sessionId,
            error: error instanceof Error ? error.message : 'Failed to start recording',
          })
        }
      }
    )

    // Vision Recording: Stop recording session (finalizes last problem)
    socket.on('stop-vision-recording', async ({ sessionId }: { sessionId: string }) => {
      if (!(await isKidScreenOnceAdmitted(socket, String(sessionId ?? '')))) return
      try {
        const recorder = VisionRecorder.getInstance()
        await recorder.stopSession(sessionId)
        console.log(`📹 Stopped vision recording session for ${sessionId}`)

        // Clean up throttle map
        lastDvrBufferInfoEmit.delete(sessionId)

        // Notify the session that recording stopped
        socket.emit('vision-recording-stopped', { sessionId })
        socket.to(`session:${sessionId}`).emit('vision-recording-stopped', { sessionId })
      } catch (error) {
        console.error('Error stopping vision recording:', error)
      }
    })

    // Vision Recording: Handle problem marker (triggers encoding on problem transitions)
    // NOTE: Markers are always processed - if no recording session exists, one is auto-started
    // for metadata-only capture (student answers without video)
    socket.on(
      'vision-problem-marker',
      async ({
        sessionId,
        problemNumber,
        partIndex,
        eventType,
        isCorrect,
        epochNumber,
        attemptNumber,
        isRetry,
        isManualRedo,
        slotId,
        problem,
      }: {
        sessionId: string
        problemNumber: number
        partIndex: number
        eventType: 'problem-shown' | 'answer-submitted' | 'feedback-shown'
        isCorrect?: boolean
        epochNumber?: number
        attemptNumber?: number
        isRetry?: boolean
        isManualRedo?: boolean
        /** Ignored: the session's own player is used */
        playerId?: string
        slotId?: string
        problem?: { terms: number[]; answer: number }
      }) => {
        // From the kid's admitted screen only
        if (!(await isKidScreenOnceAdmitted(socket, String(sessionId ?? '')))) return
        // The numbers name the recording's files: anything but a safe
        // non-negative integer is ignored (epoch and attempt may be absent or null)
        const isCount = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0
        if (
          !isCount(problemNumber) ||
          (epochNumber != null && !isCount(epochNumber)) ||
          (attemptNumber != null && !isCount(attemptNumber))
        ) {
          return
        }
        const recorder = VisionRecorder.getInstance()
        const playerId = sessionPlayerOf(socket, sessionId)

        // Auto-start a metadata-only session if one doesn't exist
        // This allows capturing student answers even when camera isn't enabled
        if (!recorder.isRecording(sessionId) && playerId) {
          console.log(
            `📝 Auto-starting metadata-only recording session for ${sessionId} (no camera)`
          )
          recorder.startSession(sessionId, playerId)
        }

        if (recorder.isRecording(sessionId)) {
          // This triggers encoding when 'problem-shown' arrives for the next problem
          await recorder.onProblemMarker(sessionId, {
            problemNumber,
            partIndex,
            eventType,
            isCorrect,
            epochNumber: epochNumber ?? 0,
            attemptNumber: attemptNumber ?? 1,
            isRetry: isRetry ?? false,
            isManualRedo: isManualRedo ?? false,
            slotId: slotId ?? '',
            problem,
          })
        }
      }
    )

    // Vision Recording: DVR scrub request (get frame at offset)
    // Observers admitted to the session's room only (a share holder too)
    socket.on(
      'vision-scrub',
      async ({ sessionId, offsetMs }: { sessionId: string; offsetMs: number }) => {
        if (!(await isMemberOnceAdmitted(socket, String(sessionId ?? '')))) return
        const recorder = VisionRecorder.getInstance()
        const frame = recorder.getDvrFrame(sessionId, offsetMs)

        if (frame) {
          socket.emit('vision-scrub-frame', {
            sessionId,
            imageData: frame.imageData,
            // The reading recorded with the frame, so scrubbing shows it too
            detectedValue: frame.detectedValue,
            confidence: frame.confidence,
            timestamp: frame.timestamp,
            offsetMs,
          })
        }
      }
    )

    // Vision Recording: Get DVR buffer availability info
    socket.on('vision-buffer-info', async ({ sessionId }: { sessionId: string }) => {
      if (!(await isMemberOnceAdmitted(socket, String(sessionId ?? '')))) return
      const recorder = VisionRecorder.getInstance()
      const info = recorder.getDvrBufferInfo(sessionId)

      socket.emit('vision-buffer-info', {
        sessionId,
        available: info !== null,
        ...(info || {}),
      })
    })

    // Remote Camera: who may use a pairing is decided in camera-room-access.ts. A join or
    // subscribe in flight on this socket is kept here by pairing: a relay sent right after it
    // (the phone's first torch state, a screen's first set-mode) is handled once it is decided,
    // in the order sent, instead of being dropped as not yet admitted.
    const remoteCameraAdmitting = new Map<string, Promise<void>>()
    const admitRemoteCamera = (sessionId: string, admit: () => Promise<void>) => {
      const pending = admit().finally(() => {
        if (remoteCameraAdmitting.get(sessionId) === pending)
          remoteCameraAdmitting.delete(sessionId)
      })
      remoteCameraAdmitting.set(sessionId, pending)
      return pending
    }
    const afterRemoteCameraAdmission = (sessionId: unknown, handle: () => void) => {
      const pending =
        typeof sessionId === 'string' ? remoteCameraAdmitting.get(sessionId) : undefined
      if (pending) pending.then(handle, handle)
      else handle()
    }

    // Remote Camera: Phone joins a remote camera session, with the pairing's phone token (from
    // the QR's fragment); a pairing from before the token is joined without one
    socket.on(
      'remote-camera:join',
      ({ sessionId, phoneToken }: { sessionId: string; phoneToken?: string }) => {
        if (typeof sessionId !== 'string' || !sessionId) {
          socket.emit('remote-camera:error', REMOTE_CAMERA_REFUSAL)
          return
        }
        return admitRemoteCamera(sessionId, async () => {
          try {
            const session = await getRemoteCameraSession(sessionId)
            if (!mayJoinAsPhone(session, phoneToken)) {
              socket.emit('remote-camera:error', REMOTE_CAMERA_REFUSAL)
              return
            }

            // Mark phone as connected, on this socket: from now on only this socket's leave or
            // disconnect marks it gone (an older socket of the same phone may close late)
            await markPhoneConnected(sessionId, socket.id)

            // Join the session room
            await socket.join(`remote-camera:${sessionId}`)

            // Store session ID on socket for cleanup on disconnect
            socket.data.remoteCameraSessionId = sessionId

            console.log(`📱 Phone connected to remote camera session: ${sessionId}`)

            // Notify desktop that phone is connected
            socket.to(`remote-camera:${sessionId}`).emit('remote-camera:connected', {
              phoneConnected: true,
            })
          } catch (error) {
            console.error('Error joining remote camera session:', error)
            socket.emit('remote-camera:error', {
              error: 'Failed to join session',
            })
          }
        })
      }
    )

    // Remote Camera: Desktop subscribes to receive frames: the viewer that made the pairing, or
    // an admin; a pairing from before its maker was kept is adopted by its first subscriber
    socket.on('remote-camera:subscribe', ({ sessionId }: { sessionId: string }) => {
      if (typeof sessionId !== 'string' || !sessionId) {
        socket.emit('remote-camera:error', REMOTE_CAMERA_REFUSAL)
        return
      }
      return admitRemoteCamera(sessionId, async () => {
        try {
          const session = await getRemoteCameraSession(sessionId)
          const viewerId = socketViewerId(socket)
          const isAdmin = subscribeNeedsAdminCheck(session, viewerId)
            ? await isAdminViewer(socket.data.viewer)
            : false
          let decision = subscribeDecision(session, viewerId, isAdmin)
          if (decision === 'adopt' && viewerId) {
            const adopted = await adoptRemoteCameraSession(sessionId, viewerId)
            if (adopted === 'adopted') {
              console.log(`🖥️ Remote camera session ${sessionId} adopted by its first subscriber`)
            }
            // Another subscriber adopted it meanwhile: admitted only as an admin
            decision =
              adopted === 'adopted' || adopted === 'owner'
                ? 'admit'
                : adopted === 'other' && (await isAdminViewer(socket.data.viewer))
                  ? 'admit'
                  : 'refuse'
          }
          if (!session || decision !== 'admit') {
            socket.emit('remote-camera:error', REMOTE_CAMERA_REFUSAL)
            return
          }

          // The kid's screen joining is activity: the pairing lasts while it is used
          await touchRemoteCameraSession(sessionId)

          await socket.join(`remote-camera:${sessionId}`)
          const views: Set<string> = socket.data.remoteCameraViews ?? new Set()
          views.add(sessionId)
          socket.data.remoteCameraViews = views
          console.log(`🖥️ Desktop subscribed to remote camera session: ${sessionId}`)

          // Send current connection status
          socket.emit('remote-camera:status', {
            phoneConnected: session.phoneConnected,
          })
        } catch (error) {
          console.error('Error subscribing to remote camera session:', error)
          socket.emit('remote-camera:error', { error: 'Failed to subscribe' })
        }
      })
    })

    // Remote Camera: Phone sends frame to desktop (raw or cropped). Only from the phone's own
    // socket; any other socket's frame is dropped
    socket.on(
      'remote-camera:frame',
      ({
        sessionId,
        imageData,
        timestamp,
        mode,
        videoDimensions,
        detectedCorners,
        cutBy,
        columns,
        columnsBy,
      }: {
        sessionId: string
        imageData: string // Base64 JPEG
        timestamp: number
        mode?: 'raw' | 'cropped'
        cutBy?: string
        /** Cut on the slots at this column count (Gitea #68); passed on only with a valid columnsBy */
        columns?: number
        columnsBy?: 'counted' | 'setting'
        videoDimensions?: { width: number; height: number }
        detectedCorners?: {
          topLeft: { x: number; y: number }
          topRight: { x: number; y: number }
          bottomLeft: { x: number; y: number }
          bottomRight: { x: number; y: number }
        } | null
      }) =>
        afterRemoteCameraAdmission(sessionId, () => {
          if (!isPhoneOf(socket.data, sessionId)) return

          // Frames are activity: renew the pairing, at most once a minute per session
          renewRemoteCameraSessionOnFrame(sessionId).catch((error) => {
            console.error('Error renewing remote camera session on a frame:', error)
          })

          // Forward frame to desktop (all other sockets in the room)
          socket.to(`remote-camera:${sessionId}`).emit('remote-camera:frame', {
            imageData,
            timestamp,
            mode,
            videoDimensions,
            detectedCorners,
            cutBy: cutBy === 'finder' ? 'finder' : undefined,
            ...frameColumnFields(columns, columnsBy),
          })
        })
    )

    // Remote Camera: Desktop sets frame mode (raw = uncropped, cropped = use calibration).
    // Only from a socket admitted by subscribe
    socket.on(
      'remote-camera:set-mode',
      ({ sessionId, mode }: { sessionId: string; mode: 'raw' | 'cropped' }) =>
        afterRemoteCameraAdmission(sessionId, () => {
          if (!isViewerOf(socket.data, sessionId)) return
          // Forward mode change to phone
          socket.to(`remote-camera:${sessionId}`).emit('remote-camera:set-mode', {
            mode,
          })
          console.log(`🖥️ Desktop set remote camera mode to: ${mode}`)
        })
    )

    // Remote Camera: Desktop commands phone to toggle torch. Only from a socket admitted by
    // subscribe
    socket.on('remote-camera:set-torch', ({ sessionId, on }: { sessionId: string; on: boolean }) =>
      afterRemoteCameraAdmission(sessionId, () => {
        if (!isViewerOf(socket.data, sessionId)) return
        // Forward torch command to phone
        socket.to(`remote-camera:${sessionId}`).emit('remote-camera:set-torch', { on })
        console.log(`🖥️ Desktop set remote camera torch: ${on}`)
      })
    )

    // Remote Camera: Phone reports torch state to desktop. Only from the phone's own socket
    socket.on(
      'remote-camera:torch-state',
      ({
        sessionId,
        isTorchOn,
        isTorchAvailable,
      }: {
        sessionId: string
        isTorchOn: boolean
        isTorchAvailable: boolean
      }) =>
        afterRemoteCameraAdmission(sessionId, () => {
          if (!isPhoneOf(socket.data, sessionId)) return
          // Forward torch state to desktop
          socket.to(`remote-camera:${sessionId}`).emit('remote-camera:torch-state', {
            isTorchOn,
            isTorchAvailable,
          })
        })
    )

    // Remote Camera: Leave session (after a join or subscribe still in flight)
    const leaveRemoteCamera = async (sessionId: string) => {
      // No longer a subscriber from now: a set-mode sent after the leave is not passed on
      socket.data.remoteCameraViews?.delete(sessionId)
      try {
        await socket.leave(`remote-camera:${sessionId}`)

        // If this was the phone, mark as disconnected (if it is still the phone's current socket)
        if (socket.data.remoteCameraSessionId === sessionId) {
          socket.data.remoteCameraSessionId = undefined
          if ((await markPhoneDisconnected(sessionId, socket.id)) === 'other-socket') return

          console.log(`📱 Phone left remote camera session: ${sessionId}`)

          // Notify desktop
          socket.to(`remote-camera:${sessionId}`).emit('remote-camera:disconnected', {
            phoneConnected: false,
          })
        }
      } catch (error) {
        console.error('Error leaving remote camera session:', error)
      }
    }
    socket.on('remote-camera:leave', ({ sessionId }: { sessionId: string }) =>
      afterRemoteCameraAdmission(sessionId, () => {
        leaveRemoteCamera(sessionId)
      })
    )

    // Background Tasks: Subscribe to task updates
    // Its owner, an admin, or (a worksheet's) who may see the worksheet's
    // player: as the HTTP task routes decide it (task-socket-access.ts). A
    // refusal reads as a missing task
    socket.on('task:subscribe', async (taskId: string) => {
      console.log(`[SocketServer] task:subscribe received for task ${taskId}`)
      if (!(await mayUseTask(socket.data.viewer, taskId, 'follow'))) {
        socket.emit('task:error', { taskId, error: 'Task not found' })
        return
      }
      const { getTaskStateForClient, getTaskEvents } = await import('./lib/task-manager')

      socket.join(`task:${taskId}`)
      console.log(`[SocketServer] Socket ${socket.id} joined room task:${taskId}`)

      // Fetch current task state (lightweight version without large input data)
      const task = await getTaskStateForClient(taskId)

      if (!task) {
        console.log(`[SocketServer] Task ${taskId} not found`)
        socket.emit('task:error', { taskId, error: 'Task not found' })
        return
      }

      console.log(`[SocketServer] Task ${taskId} state: ${task.status}, progress: ${task.progress}`)
      // Send current state
      socket.emit('task:state', task)

      // Replay events if task is still running or pending
      if (task.status === 'running' || task.status === 'pending') {
        const events = await getTaskEvents(taskId)
        console.log(`[SocketServer] Replaying ${events.length} events for task ${taskId}`)

        for (const event of events) {
          socket.emit('task:event', {
            taskId,
            eventType: event.eventType,
            payload: event.payload,
            createdAt: event.createdAt,
            replayed: true,
          })
        }
      }
    })

    // Background Tasks: Unsubscribe from task updates
    socket.on('task:unsubscribe', (taskId: string) => {
      socket.leave(`task:${taskId}`)
    })

    // Background Tasks: Cancel a running task
    socket.on('task:cancel', async (taskId: string) => {
      if (!(await mayUseTask(socket.data.viewer, taskId, 'cancel'))) {
        socket.emit('task:error', { taskId, error: 'Cannot cancel task' })
        return
      }
      const { cancelTask } = await import('./lib/task-manager')
      const success = await cancelTask(taskId)

      if (success) {
        console.log(`[Socket] Task ${taskId} cancelled`)
      } else {
        socket.emit('task:error', { taskId, error: 'Cannot cancel task' })
      }
    })

    socket.on('disconnect', () => {
      // Track Socket.IO disconnection metrics
      socketConnections.dec()

      // Clean up co-play readiness on disconnect
      for (const [sessionId, { observerId }] of coPlayReadySessions) {
        console.log(
          `[CoPlay] Observer disconnected, removing readiness: session=${sessionId}, observer=${observerId}`
        )
        socket.to(`session:${sessionId}`).emit('observer-coplay-leave', { sessionId, observerId })
      }
      coPlayReadySessions.clear()

      // Handle remote camera cleanup on disconnect
      const remoteCameraSessionId = socket.data.remoteCameraSessionId as string | undefined
      if (remoteCameraSessionId) {
        // Fire-and-forget async cleanup (don't block disconnect handling). Only the phone's
        // current socket marks it gone: a late disconnect of an older socket of the same phone
        // must not show a streaming phone as asleep.
        // If the mark itself fails, the kid's screen is still told: only a known older socket
        // holds the event back.
        markPhoneDisconnected(remoteCameraSessionId, socket.id)
          .catch((error) => {
            console.error('Error marking the remote camera phone disconnected:', error)
            return 'error' as const
          })
          .then((result) => {
            if (result === 'other-socket') return
            io!.to(`remote-camera:${remoteCameraSessionId}`).emit('remote-camera:disconnected', {
              phoneConnected: false,
            })
            console.log(
              `📱 Phone disconnected from remote camera session: ${remoteCameraSessionId}`
            )
          })
      }
      // Don't delete session on disconnect - it persists across devices
    })
  })

  // Store in globalThis to make accessible across module boundaries
  globalThis.__socketIO = io

  // Committed session-row writes now push their session report (§4 "Push")
  registerSessionReportPush()

  // Drop vision recordings past their retention, in the background (start-up
  // is not held up; errors are logged). Also runs when a recording is saved.
  VisionRecorder.getInstance().cleanupExpiredRecordingsInBackground()

  // Initialize task manager for distributed operation
  import('./lib/task-manager')
    .then(
      ({
        cleanupZombieTasks,
        registerTaskHooks,
        initCancellationSubscriber,
        initCancellationDbSync,
      }) => {
        // Initialize Redis subscriber for cross-pod cancellation
        initCancellationSubscriber()

        // Initialize DB sync fallback for cancellation
        initCancellationDbSync()

        // Register lifecycle hooks for monitoring
        registerTaskHooks({
          onTaskCreated: (taskId, type) => {
            console.log(`[TaskManager] TASK_CREATED id=${taskId} type=${type}`)
          },
          onTaskFailed: (taskId, type, error) => {
            console.error(`[TaskManager] TASK_FAILED id=${taskId} type=${type} error=${error}`)
          },
        })

        // Clean up zombie tasks (now pod-aware)
        cleanupZombieTasks()
          .then((count) => {
            if (count > 0) {
              console.log(`[TaskManager] Cleaned up ${count} zombie task(s)`)
            }
          })
          .catch((err) => {
            console.error('[TaskManager] Failed to clean up zombie tasks:', err)
          })
      }
    )
    .catch((err) => {
      console.error('[TaskManager] Failed to import task-manager for initialization:', err)
    })

  return io
}
