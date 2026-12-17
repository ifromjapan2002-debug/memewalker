"""Local, offline Blender tool for normalized head decoration candidates.

blender --background --factory-startup --python-exit-code 1 \
  --python tools/creator-part-blender.py -- --example petal --output /tmp/petal.json
Or --glb trusted.glb --output /tmp/candidate.json (no license or release implied).
"""
import argparse
import json
import math
import pathlib
import struct
import sys
import bpy
from mathutils import Vector


def parser_args():
    p = argparse.ArgumentParser()
    pick = p.add_mutually_exclusive_group(required=True)
    pick.add_argument("--example", choices=["petal", "barrette"])
    pick.add_argument("--glb")
    p.add_argument("--output", required=True)
    p.add_argument("--width", type=float, default=0.040)
    return p.parse_args(sys.argv[sys.argv.index("--") + 1:])


def load_glb(path):
    # Self-contained GLB only; reject references before handing it to Blender.
    with pathlib.Path(path).open("rb") as f:
        header = f.read(20)
        magic, version, size, n, kind = struct.unpack("<5I", header)
        if magic != 0x46546C67 or version != 2 or kind != 0x4E4F534A or size != pathlib.Path(path).stat().st_size or size > 48 * 1024**2 or not 0 < n < 4 * 1024**2:
            raise ValueError("Invalid GLB 2.0 or outside the candidate budget")
        doc = json.loads(f.read(n))
    if any("uri" in row for k in ("buffers", "images") for row in doc.get(k, [])):
        raise ValueError("External references are not supported")
    bpy.ops.import_scene.gltf(filepath=str(pathlib.Path(path).resolve()))


def leaves(style):
    """Original shapes, created here; no imported assets or textures."""
    def plate(name, points, depth):
        n = len(points)
        verts = [(x, y, z) for z in (-depth / 2, depth / 2) for x, y in points]
        faces = [tuple(reversed(range(n))), tuple(range(n, 2*n))]
        faces.extend((i, (i+1)%n, (i+1)%n+n, i+n) for i in range(n))
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(verts, [], faces)
        mesh.update()
        ob = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(ob)
        bevel = ob.modifiers.new("Rounded edge", "BEVEL")
        bevel.width = .0011
        bevel.segments = 3
        bevel.affect = 'EDGES'
    if style == "barrette":
        plate("Slim rounded barrette", [(-.019,-.003),(.019,-.003),(.021,0),(.019,.003),(-.019,.003),(-.021,0)], .004)
        plate("Mini diamond clasp", [(0,-.006),(.006,0),(0,.006),(-.006,0)], .005)
    else:
        coords=[]
        for k in range(60):
            a=math.pi*2*k/60
            r=(.013+.0045*math.cos(5*a))
            coords.append((r*math.cos(a),r*math.sin(a)))
        plate("Five petals", coords, .004)
        plate("Raised centre", [(.005*math.cos(k*math.pi/7),.005*math.sin(k*math.pi/7)) for k in range(14)], .006)


def main():
    a = parser_args()
    if not 0.012 <= a.width <= 0.080:
        raise ValueError("Preview width must be between 12 and 80 mm")
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    if a.glb:
        load_glb(a.glb)
    else:
        leaves(a.example)
    deps = bpy.context.evaluated_depsgraph_get()
    pts = []
    triangles = []
    for ob in sorted(bpy.context.scene.objects, key=lambda o:o.name):
        if ob.type != 'MESH':
            continue
        evaluated = ob.evaluated_get(deps)
        mesh = evaluated.to_mesh()
        try:
            mesh.calc_loop_triangles()
            transform = evaluated.matrix_world
            base = len(pts)
            for v in mesh.vertices:
                p = transform @ v.co
                pts.append((p.x, p.z, -p.y) if a.glb else tuple(p))
            reverse = transform.to_3x3().determinant() < 0
            for t in mesh.loop_triangles:
                i, j, k = t.vertices
                triangles.append((base+i, base+(k if reverse else j), base+(j if reverse else k)))
        finally:
            evaluated.to_mesh_clear()
    if not pts or len(pts)>12000 or len(triangles)>18000:
        raise ValueError("Mesh is empty or too dense; remesh and simplify before intake")
    lo=[min(p[i] for p in pts) for i in range(3)]
    hi=[max(p[i] for p in pts) for i in range(3)]
    scale=a.width/max(hi[0]-lo[0],1e-6)
    if not math.isfinite(scale) or scale>1e5:
        raise ValueError("Degenerate part")
    mid=Vector([(lo[0]+hi[0])*.5,(lo[1]+hi[1])*.5,hi[2]])
    vertices=[tuple(round(v,7) for v in (Vector(p)-mid)*scale) for p in pts]
    triangles=[t for t in triangles if (Vector(vertices[t[1]])-Vector(vertices[t[0]])).cross(Vector(vertices[t[2]])-Vector(vertices[t[0]])).length_squared>1e-20]
    result={"schema":1,"slot":"head-decoration","anchor":"head","unit":"m","vertices":vertices,"triangles":triangles}
    pathlib.Path(a.output).write_text(json.dumps(result,separators=(",",":"))+"\n",encoding="utf-8")
    print("Prepared local candidate:",len(vertices),"vertices,",len(triangles),"triangles")


if __name__=="__main__":
    main()
