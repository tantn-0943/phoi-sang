"""Pack each .glb under models/ into a .glb.json (base64), because the claude.ai artifact host
only serves web types such as .json. Run: python3 scripts/pack_glb.py"""
import base64, json, pathlib

root = pathlib.Path(__file__).resolve().parent.parent / 'models'
for glb in sorted(root.glob('*/*.glb')):
    out = glb.with_suffix('.glb.json')
    out.write_text(json.dumps({'format': 'glb-base64', 'source': glb.name, 'b64': base64.b64encode(glb.read_bytes()).decode()}, separators=(',', ':')))
    print(out.name, out.stat().st_size)
