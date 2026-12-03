/**
 * Make a training session's model the one served for its type (server only).
 *
 * The one path used by the activate route, a session saved with setActive and
 * a finished training run. Order matters: the store's pointer is what devices
 * load, so it is written first; then the database flags follow in one batch
 * (atomic in libSQL): every other active row of the type off, this one on.
 * If the database step fails the pointer is already right, and running this
 * again repairs the flags. Running it on a session already served and flagged
 * changes nothing a device sees.
 */

import { and, eq, ne } from 'drizzle-orm'
import { db } from '@/db'
import {
  type VisionTrainingSession,
  visionTrainingSessions,
} from '@/db/schema/vision-training-sessions'
import { type ModelLocation, parseModelPath } from './modelPath'
import {
  activateModel,
  isServed,
  ModelFilesMissingError,
  ModelStoreNotWritableError,
} from './modelStore'

type SessionRef = Pick<VisionTrainingSession, 'id' | 'modelType' | 'modelPath'>

/** The session's model folder, or null when its modelPath is not <its type>/<id>. */
export function sessionModelLocation(session: SessionRef): ModelLocation | null {
  const location = parseModelPath(session.modelPath)
  return location && location.type === session.modelType ? location : null
}

/** The pointer names this session's model (what devices actually load). */
export async function isSessionServed(session: SessionRef): Promise<boolean> {
  const location = sessionModelLocation(session)
  return location !== null && (await isServed(location))
}

/** Pointer names it and the flag says so: nothing to do. */
export async function isSessionActive(session: SessionRef & { isActive: boolean }) {
  return session.isActive && (await isSessionServed(session))
}

/**
 * Serve this session's model, then flag it as the one active row of its type.
 * Throws ModelFilesMissingError (not a complete model: nothing changed) or
 * ModelStoreNotWritableError (this server cannot write the pointer).
 */
export async function activateSession(session: SessionRef): Promise<VisionTrainingSession> {
  const location = sessionModelLocation(session)
  if (!location) {
    throw new ModelFilesMissingError(session.modelPath, ['a <type>/<id> model folder'])
  }

  await activateModel(location)

  const [, updated] = await db.batch([
    db
      .update(visionTrainingSessions)
      .set({ isActive: false })
      .where(
        and(
          // the session's own type (sessionModelLocation checked it is the folder's)
          eq(visionTrainingSessions.modelType, session.modelType),
          eq(visionTrainingSessions.isActive, true),
          ne(visionTrainingSessions.id, session.id)
        )
      ),
    db
      .update(visionTrainingSessions)
      .set({ isActive: true })
      .where(eq(visionTrainingSessions.id, session.id))
      .returning(),
  ])
  return updated[0]
}

/** The HTTP answer for an activation error, or null for an unexpected one. */
export function activationErrorResponse(
  error: unknown,
  modelPath: string
): { status: number; body: Record<string, unknown> } | null {
  if (error instanceof ModelFilesMissingError) {
    return {
      status: 404,
      body: {
        error: 'Model files not found',
        code: error.code,
        path: modelPath,
        missing: error.missing,
      },
    }
  }
  if (error instanceof ModelStoreNotWritableError) {
    return { status: 409, body: { error: error.message, code: error.code } }
  }
  return null
}
