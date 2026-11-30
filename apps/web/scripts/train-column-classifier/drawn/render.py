"""Step 2: draw the Studio's 4-column abacus showing random numbers, as a phone would see it (Blender, headless).

Runs inside Blender, Cycles on the CPU:

  blender -b -P scripts/train-column-classifier/drawn/render.py -- OUT_DIR COUNT SEED [options]

Two scenes:

  --scene abacus (default)  the phone held 23 to 40 cm over the abacus, mostly from the near
                            side; only the abacus and a small margin are drawn (the rest of
                            the picture stays black), since the cut never looks further.
                            These become the abacus column pictures (cut.py).
  --scene desk              closer (13.5 to 16.5 cm) and always from the far side, the whole
                            picture drawn: desk around the abacus. These feed the not-abacus
                            pictures (make_negatives.py).

Each picture is random: digits, bead placement within their travel, frame/bead/desk colours,
desk wood grain or a flat colour, sky and sun light, camera distance, tilt, turn and lens.
Writes NNNNN.jpg (640x1138, JPEG 92) and NNNNN.json:
  digits    the four digits, left to right
  corners   the four corners of the cut quad in the picture (0-1, y down), as the phone marks them
  outer     the frame's four outer corners in the picture (0-1, y down)
  frame_mm  the frame's outer width and depth
  tilt_deg, dist_mm, sun_el_deg  scene settings
  quad_inset_mm  the cut quad's inset (--quad-inset-x/-y), which cut.py uses for its careful cut

The same seed draws the same scenes (Python's random.Random(SEED), drawn in a fixed order).
"""

import argparse
import json
import math
import os
import random
import sys

SCENES = ("abacus", "desk")


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    ap = argparse.ArgumentParser(prog="blender -b -P render.py --", description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("out_dir")
    ap.add_argument("count", type=int)
    ap.add_argument("seed", type=int)
    ap.add_argument("--scene", choices=SCENES, default="abacus")
    ap.add_argument("--parts", default=None,
                    help="folder with frame4.stl, bead.stl, layout.json (default: data/vision-training/drawn/parts)")
    ap.add_argument("--quad-inset-x", type=float, default=10.7,
                    help="cut quad: distance (mm) of its corners from the frame's left/right outer edges")
    ap.add_argument("--quad-inset-y", type=float, default=8.5,
                    help="cut quad: distance (mm) of its corners from the frame's top/bottom outer edges")
    ap.add_argument("--samples", type=int, default=16, help="Cycles samples (denoised; default 16)")
    ap.add_argument("--threads", type=int, default=4, help="Cycles CPU threads (default 4)")
    ap.add_argument("--gpu", action="store_true", help="try Metal GPU rendering instead of the CPU")
    return ap.parse_args(argv)


ARGS = parse_args()

try:
    import bpy
    from bpy_extras.object_utils import world_to_camera_view
    from mathutils import Matrix, Quaternion, Vector
except ImportError:
    sys.exit("render.py runs inside Blender: blender -b -P render.py -- OUT_DIR COUNT SEED [options]")

HERE = os.path.dirname(os.path.abspath(__file__))
PARTS = ARGS.parts or os.path.join(HERE, "..", "..", "..", "data", "vision-training", "drawn", "parts")
with open(os.path.join(PARTS, "layout.json")) as f:
    L = json.load(f)
# Layout, mm, from the model's own arithmetic (export_parts.py). x across the columns, y along them.
FW, FD, FH = L["frame_w"], L["outer_d"], L["s_fh"]  # frame outer width, depth, height
BW, EM, CP = L["s_bw"], L["s_em"], L["s_cp"]  # border, field edge to first column centre, column pitch
ELO, EHI = L["s_elo"], L["s_ehi"]  # earth bead centre travel: bottom rest, top of travel
HLO, HHI = L["s_hlo"], L["s_hhi"]  # heaven bead centre travel: counted (down), top
BL = L["s_bl"]  # bead length along the rod
QX, QY = ARGS.quad_inset_x, ARGS.quad_inset_y

rng = random.Random(ARGS.seed)
os.makedirs(ARGS.out_dir, exist_ok=True)


def jitter(colour, spread):
    """Each channel scaled by a random 1 +- spread, kept in 0-1; RGBA."""
    return tuple(max(0.0, min(1.0, v * (1 + rng.uniform(-spread, spread)))) for v in colour) + (1.0,)


def setup_render():
    # Start from an empty scene, not this machine's startup file (default cube, light, camera).
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    try:
        if not ARGS.gpu:
            raise RuntimeError("cpu chosen")
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"
        prefs.get_devices()
        for d in prefs.devices:
            d.use = True
        sc.cycles.device = "GPU"
    except Exception as e:
        print("GPU not set:", e)
    sc.cycles.samples = ARGS.samples
    sc.cycles.use_denoising = True
    sc.render.use_persistent_data = True
    sc.render.threads_mode = "FIXED"
    sc.render.threads = ARGS.threads
    # abacus: draw only the region around the frame (set per picture); desk: the whole picture
    sc.render.use_border = ARGS.scene == "abacus"
    sc.render.use_crop_to_border = False
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = 640, 1138, 100
    sc.render.image_settings.file_format = "JPEG"
    sc.render.image_settings.quality = 92
    sc.view_settings.view_transform = "Standard"
    return sc


def material(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    return m, m.node_tree.nodes["Principled BSDF"]


def load_stl(path):
    bpy.ops.wm.stl_import(filepath=path)
    o = bpy.context.selected_objects[0]
    try:
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(35))
    except Exception:
        pass
    return o


def build_scene(sc):
    frame = load_stl(os.path.join(PARTS, "frame4.stl"))
    frame_mat, frame_bsdf = material("frame")
    frame.data.materials.append(frame_mat)
    bead0 = load_stl(os.path.join(PARTS, "bead.stl"))
    bead_mat, bead_bsdf = material("bead")
    bead0.data.materials.append(bead_mat)
    beads = []
    for _ in range(4):
        col = []
        for _ in range(5):  # four earth beads, then the heaven bead
            o = bead0.copy()
            sc.collection.objects.link(o)
            col.append(o)
        beads.append(col)
    bead0.hide_render = True

    # Desk: a big plane with a wave-texture wood grain through a two-colour ramp.
    bpy.ops.mesh.primitive_plane_add(size=3000, location=(FW / 2, FD / 2, -0.05))
    desk = bpy.context.object
    desk_mat, desk_bsdf = material("desk")
    desk.data.materials.append(desk_mat)
    nt = desk_mat.node_tree
    wave = nt.nodes.new("ShaderNodeTexWave")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    mapping = nt.nodes.new("ShaderNodeMapping")
    coords = nt.nodes.new("ShaderNodeTexCoord")
    nt.links.new(coords.outputs["Object"], mapping.inputs["Vector"])
    nt.links.new(mapping.outputs["Vector"], wave.inputs["Vector"])
    nt.links.new(wave.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], desk_bsdf.inputs["Base Color"])

    world = bpy.data.worlds.new("world")
    sc.world = world
    world.use_nodes = True
    sky = world.node_tree.nodes["Background"]
    sun_light = bpy.data.lights.new("sun", "SUN")
    sun = bpy.data.objects.new("sun", sun_light)
    sc.collection.objects.link(sun)
    cam_data = bpy.data.cameras.new("cam")
    cam = bpy.data.objects.new("cam", cam_data)
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam_data.sensor_fit = "VERTICAL"
    cam_data.sensor_height = 36
    cam_data.clip_start = 10
    cam_data.clip_end = 5000
    return dict(beads=beads, frame_bsdf=frame_bsdf, bead_bsdf=bead_bsdf, desk_bsdf=desk_bsdf, wave=wave,
                ramp=ramp, mapping=mapping, sky=sky, sun=sun, sun_light=sun_light, cam=cam, cam_data=cam_data)


def place_beads(s, digits):
    for c, digit in enumerate(digits):
        x = BW + EM + CP * c
        heaven, counted = digit >= 5, digit % 5
        gap_top, gap_bottom = rng.uniform(0, 1.0), rng.uniform(0, 1.0)
        # Counted earth beads pushed up against the top of travel, the rest resting at the bottom,
        # each a bead length apart plus a little slack.
        ys = [EHI - gap_top - (BL + rng.uniform(0, 0.6)) * m for m in range(counted)]
        ys += [ELO + gap_bottom + (BL + rng.uniform(0, 0.6)) * m for m in range(4 - counted)]
        ys.append((HLO + rng.uniform(0, 0.6)) if heaven else (HHI - rng.uniform(0, 0.6)))
        for o, y in zip(s["beads"][c], ys):
            o.location = (x + rng.uniform(-0.15, 0.15), BW + y, 0)
            o.rotation_euler = (0, 0, math.radians(rng.uniform(-1.5, 1.5)))


def randomise_look(s):
    s["frame_bsdf"].inputs["Base Color"].default_value = jitter((0.80, 0.72, 0.55), 0.12)
    s["frame_bsdf"].inputs["Roughness"].default_value = rng.uniform(0.45, 0.8)
    s["bead_bsdf"].inputs["Base Color"].default_value = jitter((0.13, 0.075, 0.06), 0.25)
    s["bead_bsdf"].inputs["Roughness"].default_value = rng.uniform(0.35, 0.7)
    ramp = s["ramp"].color_ramp
    ramp.elements[0].color = jitter((0.22, 0.11, 0.04), 0.3)  # wood
    ramp.elements[1].color = jitter((0.42, 0.24, 0.10), 0.3)
    if rng.random() < 0.45:  # a painted or plastic desk: one colour, grey or not
        base = [rng.uniform(0.05, 0.9)] * 3 if rng.random() < 0.5 else [rng.uniform(0.05, 0.9) for _ in range(3)]
        ramp.elements[0].color = jitter(base, 0.1)
        ramp.elements[1].color = jitter(base, 0.25)
    s["wave"].inputs["Scale"].default_value = rng.uniform(0.004, 0.012)
    s["wave"].inputs["Distortion"].default_value = rng.uniform(2, 8)
    s["mapping"].inputs["Rotation"].default_value = (0, 0, rng.uniform(0, math.pi))
    s["desk_bsdf"].inputs["Roughness"].default_value = rng.uniform(0.4, 0.95)
    s["sky"].inputs["Strength"].default_value = rng.uniform(0.25, 0.9)
    s["sky"].inputs["Color"].default_value = jitter((1.0, 0.95, 0.88), 0.06)
    elevation, azimuth = math.radians(rng.uniform(25, 85)), rng.uniform(0, 2 * math.pi)
    s["sun"].rotation_euler = (math.pi / 2 - elevation, 0, azimuth)
    s["sun_light"].energy = rng.uniform(0.4, 4.0)
    s["sun_light"].angle = math.radians(rng.uniform(1, 25))
    s["sun_light"].color = jitter((1.0, 0.93, 0.82), 0.08)[:3]
    return elevation


def place_camera(sc, s):
    """Aim the phone at a point near the abacus; retry until the whole frame is inside the picture."""
    cam, cam_data = s["cam"], s["cam_data"]
    for _ in range(40):
        if ARGS.scene == "abacus":
            target = Vector((FW / 2 + rng.uniform(-35, 35), FD / 2 + rng.uniform(-70, 70), FH))
            tilt, dist = math.radians(rng.uniform(0, 32)), rng.uniform(230, 400)
            side = rng.choice([1, 1, 1, -1])  # mostly from the near side, sometimes from across
        else:
            target = Vector((FW / 2 + rng.uniform(-18, 18), FD / 2 + rng.uniform(-25, 25), FH))
            tilt, dist = math.radians(rng.uniform(0, 25)), rng.uniform(135, 165)
            side = -1  # always from across (no random draw here, as the original whole-desk drawings)
        phi = (-math.pi / 2 if side > 0 else math.pi / 2) + math.radians(rng.gauss(0, 14))
        back = Vector((math.cos(phi), math.sin(phi), 0))  # ground direction from the abacus to the phone
        view = math.sin(tilt) * back + math.cos(tilt) * Vector((0, 0, 1))
        loc = target + dist * view
        fwd = (target - loc).normalized()
        up = (-back - (-back).dot(fwd) * fwd).normalized()
        right = fwd.cross(up)
        turn = Quaternion((0, 0, 1), math.radians(rng.gauss(0, 6)))  # phone not held square
        cam.location = loc
        cam.rotation_mode = "QUATERNION"
        cam.rotation_quaternion = Matrix((right, up, -fwd)).transposed().to_quaternion() @ turn
        cam_data.lens = rng.uniform(24, 30)
        bpy.context.view_layer.update()
        outer = [world_to_camera_view(sc, cam, Vector((x, y, FH))) for x, y in ((0, 0), (FW, 0), (FW, FD), (0, FD))]
        if all(0.04 < o.x < 0.96 and 0.04 < o.y < 0.96 for o in outer):
            break
    return outer, tilt, dist


def main():
    sc = setup_render()
    s = build_scene(sc)
    for n in range(ARGS.count):
        digits = [rng.randrange(10) for _ in range(4)]
        place_beads(s, digits)
        elevation = randomise_look(s)
        outer, tilt, dist = place_camera(sc, s)
        sc.render.border_min_x = max(0, min(o.x for o in outer) - 0.035)
        sc.render.border_max_x = min(1, max(o.x for o in outer) + 0.035)
        sc.render.border_min_y = max(0, min(o.y for o in outer) - 0.03)
        sc.render.border_max_y = min(1, max(o.y for o in outer) + 0.03)

        def wobble():
            return rng.uniform(-1.2, 1.2)  # mm: where a person taps the corners

        quad_mm = {
            "topLeft": (QX + wobble(), FD - QY + wobble()),
            "topRight": (FW - QX + wobble(), FD - QY + wobble()),
            "bottomRight": (FW - QX + wobble(), QY + wobble()),
            "bottomLeft": (QX + wobble(), QY + wobble()),
        }
        corners = {}
        for name, (x, y) in quad_mm.items():
            uv = world_to_camera_view(sc, s["cam"], Vector((x, y, FH)))
            corners[name] = {"x": uv.x, "y": 1 - uv.y}
        sc.render.filepath = os.path.join(ARGS.out_dir, f"{n:05d}.jpg")
        bpy.ops.render.render(write_still=True)
        with open(os.path.join(ARGS.out_dir, f"{n:05d}.json"), "w") as f:
            json.dump({
                "digits": digits,
                "corners": corners,
                "frame_mm": [FW, FD],
                "outer": [[o.x, 1 - o.y] for o in outer],
                "tilt_deg": math.degrees(tilt),
                "dist_mm": dist,
                "sun_el_deg": math.degrees(elevation),
                "quad_inset_mm": [QX, QY],
            }, f)
    print("rendered", ARGS.count)


main()
