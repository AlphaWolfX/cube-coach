"""Builds the studio and the cube in Blender. Coordinates in, out: see studio.json."""
import json, math, os
import bpy, numpy as np
from mathutils import Matrix
import cube, shape

HERE = os.path.dirname(os.path.abspath(__file__))
STUDIO = json.load(open(next(p for p in (f'{HERE}/studio.json', f'{HERE}/../../src/view3d/photo/studio.json') if os.path.exists(p))))
MASK = os.path.join(os.environ.get('PHOTO_SCRATCH', '/tmp'), 'mark-mask.png')
CELLS = os.path.join(os.environ.get('PHOTO_SCRATCH', '/tmp'), 'honeycomb.png')

# Blender has z up and y away from you.
TO_BLENDER = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)


def linear(hex_):
    v = [int(hex_[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4 for c in v]


def draw_mark(path, n=2048):
    """The mark as a mask, from the same outline the app draws."""
    import re
    from PIL import Image, ImageDraw
    d = re.search(r' d="([^"]+)"', open(f'{HERE}/mark.svg').read()).group(1)
    im = Image.new('L', (n * 2, n * 2), 0)
    draw = ImageDraw.Draw(im)
    for i, part in enumerate(p for p in d.split('Z') if p):
        pts = [tuple(float(v) * n * 2 / 1000 for v in q.split()) for q in part[1:].split('L')]
        draw.polygon(pts, fill=0 if i == 2 else 255)
    im.resize((n, n), Image.LANCZOS).save(path)


def draw_honeycomb(path, wide=512):
    """One repeat of the honeycomb, 1 cell wide and sqrt(3) high: white on the lines between cells."""
    from PIL import Image
    step = np.array([1, 3 ** .5])
    tall = round(wide * step[1])
    x, y = np.meshgrid((np.arange(wide) + .5) / wide, (np.arange(tall) + .5) / tall * step[1])
    at = np.stack([x, y], -1)
    a, b = at % step - step / 2, (at - step / 2) % step - step / 2
    c = np.abs(np.where((a ** 2).sum(-1, keepdims=True) < (b ** 2).sum(-1, keepdims=True), a, b))
    edge = .5 - np.maximum(c[..., 0], c @ [.5, .75 ** .5])      # how far from the nearest line, in cells
    t = np.clip(edge / STUDIO['honeycomb']['line'], 0, 1)
    Image.fromarray(np.rint((1 - t * t * (3 - 2 * t)) * 255).astype(np.uint8)).save(path)


class Nodes:
    def __init__(self, tree):
        self.nodes, self.links = tree.nodes, tree.links

    def new(self, kind, **settings):
        n = self.nodes.new(kind)
        for k, v in settings.items():
            setattr(n, k, v)
        return n

    def put(self, value, socket):
        if hasattr(value, 'node'):
            self.links.new(value, socket)
        else:
            socket.default_value = value

    def math(self, op, *args):
        n = self.new('ShaderNodeMath', operation=op)
        for i, a in enumerate(args):
            self.put(a, n.inputs[i])
        return n.outputs[0]

    def mix(self, f, a, b):
        return self.math('ADD', self.math('MULTIPLY', f, b), self.math('MULTIPLY', self.math('SUBTRACT', 1.0, f), a))

    def mix_colour(self, f, a, b):
        n = self.new('ShaderNodeMix', data_type='RGBA')
        self.put(f, n.inputs[0]); self.put(a, n.inputs[6]); self.put(b, n.inputs[7])
        return n.outputs[2]

    def step(self, a, b, v):
        n = self.new('ShaderNodeMapRange', interpolation_type='SMOOTHSTEP')
        for i, u in enumerate((v, a, b, 0.0, 1.0)):
            self.put(u, n.inputs[i])
        return n.outputs[0]

    def scale(self, colour, k):
        n = self.new('ShaderNodeVectorMath', operation='SCALE')
        self.put(colour, n.inputs[0]); self.put(k, n.inputs['Scale'])
        return n.outputs[0]

    def attribute(self, name):
        return self.new('ShaderNodeAttribute', attribute_type='OBJECT', attribute_name=name).outputs


def honeycomb(n, x, y, z, normal):
    """1 on the lines of the honeycomb on a corner's flat inner sides. Seen along x it's laid out in y and z, and so on round."""
    M = n.math
    nx, ny = (M('GREATER_THAN', M('ABSOLUTE', v), .9) for v in normal.outputs[:2])
    u = n.mix(nx, n.mix(ny, x, z), y)
    v = n.mix(nx, n.mix(ny, y, x), z)
    cells = STUDIO['honeycomb']['cells']
    at = n.new('ShaderNodeCombineXYZ')
    n.put(M('MULTIPLY', u, cells), at.inputs[0])
    n.put(M('MULTIPLY', v, cells / 3 ** .5), at.inputs[1])
    im = n.new('ShaderNodeTexImage', extension='REPEAT')
    im.image = bpy.data.images.load(CELLS, check_existing=True)
    im.image.colorspace_settings.name = 'Non-Color'
    n.links.new(at.outputs[0], im.inputs[0])
    return im.outputs['Color']


def plastic(kind):
    """One material per kind of piece. Colours come from attributes on each object, so all 26 share it."""
    m = bpy.data.materials.new(kind)
    m.use_nodes = True
    n = Nodes(m.node_tree)
    b = n.nodes['Principled BSDF']
    M, H = n.math, shape.H
    pos = n.new('ShaderNodeTexCoord').outputs['Object']
    sep = n.new('ShaderNodeSeparateXYZ')
    n.links.new(pos, sep.inputs[0])
    x, y, z = sep.outputs
    colour = lambda a: n.attribute('c' + a)['Color']
    depth = shape.SHELL[kind]
    if kind == 'corner':
        q = n.mix_colour(M('GREATER_THAN', x, y), colour('y'), colour('x'))
        mx = M('MAXIMUM', x, y)
        q = n.mix_colour(M('GREATER_THAN', z, mx), q, colour('z'))
        top, low = M('MAXIMUM', mx, z), M('MINIMUM', M('MINIMUM', x, y), z)
        middle = M('SUBTRACT', M('SUBTRACT', M('ADD', M('ADD', x, y), z), top), low)
        r, p = shape.TONGUE                     # shape.corner_shell, in nodes
        near = M('MAXIMUM', M('DIVIDE', M('SUBTRACT', r - H, middle), r), 0.0)
        deep = M('MINIMUM', shape.STAR, M('ADD', depth, M('MULTIPLY', r, M('POWER', near, p))))
        skin = M('GREATER_THAN', top, M('SUBTRACT', H, deep))
        glow = M('MULTIPLY', M('MULTIPLY', n.step(-.14, -.34, middle), n.step(H - .75, H - .35, top)), shape.GLOW)
    elif kind == 'edge':
        q = n.mix_colour(M('GREATER_THAN', z, x), colour('x'), colour('z'))
        flat = M('GREATER_THAN', M('ABSOLUTE', y), .482)
        skin = M('GREATER_THAN', M('MAXIMUM', x, z), n.mix(flat, H - depth, H - .05))
    else:
        skin = M('GREATER_THAN', z, H - depth)
        at = n.new('ShaderNodeMapping')
        at.inputs['Location'].default_value = (.5, .5, 0)
        n.links.new(pos, at.inputs['Vector'])
        im = n.new('ShaderNodeTexImage', extension='CLIP', interpolation='Cubic')
        im.image = bpy.data.images.load(MASK, check_existing=True)
        im.image.colorspace_settings.name = 'Non-Color'
        n.links.new(at.outputs[0], im.inputs[0])
        drawn = M('MULTIPLY', M('MULTIPLY', im.outputs['Color'], n.attribute('mark')['Fac']), M('GREATER_THAN', z, .45))
        q = n.mix_colour(drawn, colour('z'), (*linear(STUDIO['mark']), 1))
    S, I, K = STUDIO['shell'], STUDIO['inner'], STUDIO['black']
    black = n.attribute('black')['Fac']
    put = lambda v, name: n.put(v, b.inputs[name])
    # Black pieces are a touch lighter where the surface curves, so their shape reads.
    nrm = n.new('ShaderNodeSeparateXYZ')
    n.links.new(n.new('ShaderNodeTexCoord').outputs['Normal'], nrm.inputs[0])
    flattest = M('MAXIMUM', M('MAXIMUM', *(M('ABSOLUTE', v) for v in nrm.outputs[:2])), M('ABSOLUTE', nrm.outputs[2]))
    curve = n.new('ShaderNodeMapRange', clamp=True)
    for i, v in enumerate((flattest, .985, .80, 0.0, 1.0)):
        n.put(v, curve.inputs[i])
    q = n.mix_colour(M('MULTIPLY', curve.outputs[0], black), q, (*linear(K['edge']), 1))
    # Frosted inner plastic would show as a pale patch in the gloss beside it, so reflections see it as near black.
    mirrored = n.new('ShaderNodeLightPath').outputs['Is Glossy Ray']
    inside = n.attribute('inner')['Color']
    if kind == 'corner':
        inside = n.mix_colour(glow, inside, q)
        inside = n.mix_colour(honeycomb(n, x, y, z, nrm), inside, n.scale(inside, STUDIO['honeycomb']['shade']))
    inside = n.mix_colour(mirrored, inside, (*[I['reflectedAs']] * 3, 1))
    put(n.mix_colour(skin, inside, q), 'Base Color')
    put(n.mix(black, n.mix(skin, I['roughness'], S['roughness']), K['roughness']), 'Roughness')
    put(n.mix(black, n.mix(skin, I['coat'], S['coat']), K['coat']), 'Coat Weight')
    put(n.mix(black, .5, K['specular'] * .5), 'Specular IOR Level')
    put(S['ior'], 'IOR'); put(S['coatIor'], 'Coat IOR'); put(S['coatRoughness'], 'Coat Roughness')
    return m


def mesh(kind, resolution):
    v, f = shape.fine_mesh(kind, resolution)
    me = bpy.data.meshes.new(kind)
    me.vertices.add(len(v)); me.vertices.foreach_set('co', v.astype(np.float32).ravel())
    me.loops.add(len(f) * 3); me.loops.foreach_set('vertex_index', f.astype(np.int32).ravel())
    me.polygons.add(len(f)); me.polygons.foreach_set('loop_start', np.arange(0, len(f) * 3, 3, dtype=np.int32))
    me.polygons.foreach_set('use_smooth', np.ones(len(f), bool))
    me.update()
    me.normals_split_custom_set_from_vertices(shape.normals(kind, v).tolist())
    return me


def matrix4(r, t=(0, 0, 0)):
    m = np.eye(4)
    m[:3, :3] = r
    m[:3, 3] = t
    return Matrix(m.tolist())


def piece_rotation(slot, state, twist):
    """How the canonical piece sits in this slot. Only the white centre's matters: its mark points at blue."""
    if shape.KIND_OF[slot] != 'centre' or cube.stickers(state, slot)[slot] != 'U':
        return shape.placement(slot), 0
    n = np.array(slot)
    face = next(f for f, v in cube.NORMAL.items() if v == slot)
    base = np.array((0, 0, -1)) if face == 'U' else np.array((0, 1, 0))
    up = np.rint(cube.turn_matrix(face, 90 * twist) @ base).astype(int)
    return np.stack([np.cross(up, n), up, n], 1), 1


def cube_to_studio(shot):
    """The whole cube's rotation: how it's held, then the three-quarter view, then any extra tilt."""
    r = cube.rotation((0, 1, 0), STUDIO['yaw']) @ cube.hold_matrix(*shot.get('hold', ('U', 'F')))
    for axis, degrees in shot.get('tilt', []):
        r = cube.rotation(axis, degrees) @ r
    return r


def add_cube(shot, resolution):
    sc = bpy.context.scene
    P, K = STUDIO['colours'], STUDIO['black']
    state = shot.get('state') or cube.apply(cube.SOLVED, shot.get('turns', ''))
    twist = cube.quarters(shot.get('turns', ''))
    lit = shot.get('lit')
    meshes = {}
    for kind in shape.KINDS:
        meshes[kind] = mesh(kind, resolution)
        meshes[kind].materials.append(plastic(kind))
    whole = TO_BLENDER @ cube_to_studio(shot)
    turn = shot.get('turn')
    for slot in shape.SLOTS:
        kind = shape.KIND_OF[slot]
        r, marked = piece_rotation(slot, state, twist)
        on = lit is None or list(slot) in [list(s) for s in lit]
        o = bpy.data.objects.new(kind, meshes[kind])
        o['mark'] = float(marked and on)
        o['black'] = float(not on)
        letters = cube.stickers(state, slot)
        # The white plastic lets a little of the piece's own colours through.
        own = np.mean([linear(P[cube.COLOUR[l]]) for l in letters.values()], 0)
        white, tint = np.array(linear(STUDIO['inner']['colour'])), STUDIO['inner']['tint']
        o['inner'] = [*(white + (own - white) * tint if on else linear(K['inner'])), 1]
        for i, a in enumerate('xyz'):
            letter = letters.get(tuple(int(v) for v in r[:, i]))
            o['c' + a] = [*linear(K['colour'] if not on else P[cube.COLOUR[letter]] if letter else STUDIO['inner']['colour']), 1]
        spin = np.eye(3)
        if turn and np.dot(slot, cube.NORMAL[turn[0]]) == 1:
            spin = cube.turn_matrix(*turn)
        o.matrix_world = matrix4(whole @ spin @ r, whole @ spin @ slot)
        sc.collection.objects.link(o)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=48, radius=STUDIO['core']['radius'])
    core = bpy.context.object
    bpy.ops.object.shade_smooth()
    m = bpy.data.materials.new('core')
    m.use_nodes = True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*linear(STUDIO['core']['colour']), 1)
    core.data.materials.append(m)


def add_studio(light):
    sc = bpy.context.scene
    c = STUDIO['camera']
    look = lambda o: o.location.to_track_quat('Z', 'Y').to_euler()
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    el = math.radians(c['elevation'])
    cam.location = TO_BLENDER @ np.array([0, math.sin(el), math.cos(el)]) * c['distance']
    cam.rotation_euler = look(cam)
    cam.data.sensor_width = 36
    cam.data.lens = 36 * c['distance'] / c['field']
    sc.collection.objects.link(cam)
    sc.camera = cam
    for p in light['panels']:
        l = bpy.data.lights.new('panel', 'AREA')
        l.shape, l.size, l.size_y, l.energy = 'RECTANGLE', *p['size'], p['watts']
        o = bpy.data.objects.new('panel', l)
        o.location = TO_BLENDER @ np.array(p['at'], float)
        o.rotation_euler = look(o)
        o.visible_glossy = p['reflected']
        sc.collection.objects.link(o)
    w = bpy.data.worlds.new('w')
    sc.world = w
    w.use_nodes = True
    n = Nodes(w.node_tree)
    direction = n.new('ShaderNodeTexCoord').outputs['Generated']
    sheen = light['sheen']
    for patch in light['patches']:
        dot = n.new('ShaderNodeVectorMath', operation='DOT_PRODUCT')
        n.links.new(direction, dot.inputs[0])
        d = TO_BLENDER @ np.array(patch['towards'], float)
        dot.inputs[1].default_value = d / np.linalg.norm(d)
        sheen = n.math('ADD', sheen, n.math('MULTIPLY', n.math('POWER', n.math('MAXIMUM', dot.outputs['Value'], 0.0), patch['tightness']), patch['strength']))
    bg = n.nodes['Background']
    bg.inputs[0].default_value = (1, 1, 1, 1)
    n.links.new(n.mix(n.new('ShaderNodeLightPath').outputs['Is Glossy Ray'], light['ambient'], sheen), bg.inputs[1])


def render(shot, out, px, samples, resolution=230, threads=2):
    """Writes out.png as the app should show it and out.exr in linear light."""
    draw_mark(MASK)
    draw_honeycomb(CELLS)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    add_cube(shot, resolution)
    add_studio(STUDIO['light'])
    r = sc.render
    r.engine = 'CYCLES'
    cy = sc.cycles
    cy.samples, cy.use_denoising, cy.use_adaptive_sampling, cy.adaptive_threshold, cy.max_bounces = samples, True, True, .01, 8
    r.threads_mode, r.threads = 'FIXED', threads
    r.film_transparent = True
    r.resolution_x = r.resolution_y = px
    sc.view_settings.view_transform = 'Khronos PBR Neutral'
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_mode = 'RGBA'
    r.filepath = out + '.png'
    bpy.ops.render.render(write_still=True)
    r.image_settings.file_format = 'OPEN_EXR'
    r.image_settings.color_depth = '16'
    bpy.data.images['Render Result'].save_render(out + '.exr')
