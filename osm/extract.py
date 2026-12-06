import json, math, collections
from load import load
nodes,ways,rels=load()
LAT0,LON0=31.1975,121.3340
KX=111320*math.cos(math.radians(LAT0)); KZ=110940
def xz(n):
    la,lo,_=nodes[n]; return [round((lo-LON0)*KX,1), round(-(la-LAT0)*KZ,1)]
XMIN,XMAX,ZMIN,ZMAX=-2900,1900,-2900,2600
def inside(p,m=0): return XMIN-m<=p[0]<=XMAX+m and ZMIN-m<=p[1]<=ZMAX+m
def wpts(w): return [xz(n) for n in ways[w][0] if n in nodes]
def assemble(rel_members, role='outer'):
    segs=[ways[r][0][:] for t,r,ro in rel_members if t=='way' and r in ways and (ro==role or (role=='outer' and ro==''))]
    rings=[]
    while segs:
        cur=segs.pop(0)
        changed=True
        while cur[0]!=cur[-1] and changed:
            changed=False
            for i,s in enumerate(segs):
                if s[0]==cur[-1]: cur+=s[1:]; segs.pop(i); changed=True; break
                if s[-1]==cur[-1]: cur+=s[::-1][1:]; segs.pop(i); changed=True; break
                if s[-1]==cur[0]: cur=s[:-1]+cur; segs.pop(i); changed=True; break
                if s[0]==cur[0]: cur=s[::-1][:-1]+cur; segs.pop(i); changed=True; break
        rings.append([xz(n) for n in cur if n in nodes])
    return rings
out={'origin':[LAT0,LON0],'bounds':[XMIN,XMAX,ZMIN,ZMAX]}
# graph nodes: taxiway + parking_position + runway nodes
gid={}; gnodes=[]
def g(n):
    if n not in gid: gid[n]=len(gnodes); gnodes.append(xz(n))
    return gid[n]
out['runways']=[]
for w,(nd,t) in ways.items():
    if t.get('aeroway')=='runway':
        out['runways'].append({'ref':t.get('ref'),'width':float(t.get('width',45)),'ids':[g(n) for n in nd]})
out['taxiways']=[]
for w,(nd,t) in ways.items():
    if t.get('aeroway')=='taxiway' and t.get('construction') is None:
        p=wpts(w)
        if not any(inside(q,200) for q in p): continue
        out['taxiways'].append({'ref':t.get('ref',''),'oneway':t.get('oneway')=='yes','ids':[g(n) for n in nd]})
out['standLines']=[]
for w,(nd,t) in ways.items():
    if t.get('aeroway')=='parking_position':
        out['standLines'].append([g(n) for n in nd])
out['stands']=[]
for nid,(la,lo,t) in nodes.items():
    if t.get('aeroway')=='parking_position' and t.get('ref'):
        out['stands'].append({'ref':t['ref'],'id':g(nid)})
out['holds']=[g(nid) for nid,(la,lo,t) in nodes.items() if t.get('aeroway')=='holding_position' and nid in gid]
out['gates']=[{'ref':t.get('ref',''),'p':xz(nid)} for nid,(la,lo,t) in nodes.items() if t.get('aeroway')=='gate']
out['nodes']=gnodes
# polygons
def polys(pred):
    res=[]
    for w,(nd,t) in ways.items():
        if pred(t) and len(nd)>3 and nd[0]==nd[-1]:
            p=wpts(w)
            if any(inside(q) for q in p): res.append({'ring':p,'tags':{k:t[k] for k in ('name','building:levels','height','building','aeroway','ref','landuse','leisure','natural','water','amenity','layer','min_height','roof:shape') if k in t}})
    for r,(t,m) in rels.items():
        if t.get('type')=='multipolygon' and pred(t):
            outer=assemble(m,'outer'); inner=assemble(m,'inner')
            for ring in outer:
                if len(ring)>3 and any(inside(q) for q in ring):
                    res.append({'ring':ring,'holes':[h for h in inner if len(h)>3],'tags':{k:t[k] for k in ('name','building:levels','height','building','aeroway','landuse','leisure','natural','water','layer') if k in t}})
    return res
out['aerodrome']=[p['ring'] for p in polys(lambda t:t.get('aeroway')=='aerodrome')]
out['aprons']=polys(lambda t:t.get('aeroway')=='apron')
out['terminals']=polys(lambda t:t.get('aeroway')=='terminal')
out['hangars']=polys(lambda t:t.get('aeroway')=='hangar' or t.get('building')=='hangar')
out['buildings']=polys(lambda t:'building' in t and t.get('aeroway') not in ('terminal','hangar') and t.get('building')!='hangar')
out['water']=polys(lambda t:t.get('natural')=='water' or t.get('waterway')=='riverbank' or t.get('landuse') in ('reservoir','basin'))
out['green']=polys(lambda t:t.get('landuse') in ('grass','forest','meadow','farmland','village_green','recreation_ground','cemetery') or t.get('leisure') in ('park','garden','golf_course','pitch') or t.get('natural') in ('wood','scrub','grassland'))
out['landuse']=polys(lambda t:t.get('landuse') in ('residential','commercial','industrial','retail','construction','railway'))
out['parking']=polys(lambda t:t.get('amenity')=='parking')
def lines(pred, keys=()):
    res=[]
    for w,(nd,t) in ways.items():
        if pred(t):
            p=wpts(w)
            if len(p)>1 and any(inside(q) for q in p): res.append({'p':p,**{k:t[k] for k in keys if k in t}})
    return res
out['rail']=lines(lambda t:t.get('railway') in ('rail','subway','light_rail') ,('railway','name','service','bridge','tunnel','layer'))
out['platforms']=polys(lambda t:t.get('railway')=='platform' or t.get('public_transport')=='platform')
out['roads']=lines(lambda t:t.get('highway') in ('motorway','trunk','primary','secondary','tertiary','motorway_link','trunk_link','primary_link','residential','unclassified','service'),('highway','name','bridge','tunnel','layer','oneway','lanes','service'))
out['waterways']=lines(lambda t:t.get('waterway') in ('river','canal','stream','drain','ditch'),('waterway','name','width'))
s=json.dumps(out,ensure_ascii=False,separators=(',',':'))
open('../src/data/osm.json','w').write(s)
print(len(s)//1024,'KB', {k:len(v) for k,v in out.items() if isinstance(v,list)})
print('roads by type',collections.Counter(r['highway'] for r in out['roads']))
print('rail',collections.Counter((r.get('railway'),r.get('tunnel')) for r in out['rail']))
print('terminals',[(t['tags'].get('name'),len(t['ring']),len(t.get('holes',[]))) for t in out['terminals']])
print('aerodrome rings',[len(r) for r in out['aerodrome']])
