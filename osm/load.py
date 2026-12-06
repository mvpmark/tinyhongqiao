import xml.etree.ElementTree as ET, glob
def load():
    nodes={}; ways={}; rels={}
    for f in sorted(glob.glob('map_*.osm')):
        r=ET.parse(f).getroot()
        for e in r:
            t={x.get('k'):x.get('v') for x in e.findall('tag')}
            if e.tag=='node': nodes[e.get('id')]=(float(e.get('lat')),float(e.get('lon')),t)
            elif e.tag=='way': ways[e.get('id')]=([n.get('ref') for n in e.findall('nd')],t)
            elif e.tag=='relation': rels[e.get('id')]=(t,[(m.get('type'),m.get('ref'),m.get('role')) for m in e.findall('member')])
    return nodes,ways,rels
