"""Build the reviewed Bangkok pilot from a local BBBike extract. Requires osmium 4.4."""
import datetime
import hashlib
import json
import pathlib
import sys
import osmium

source = 'https://download.bbbike.org/osm/bbbike/Bangkok/Bangkok.osm.pbf'
# Explicit list. Review names, access and geometry before changing the snapshot.
selected = {
    'charge': 'n10309447990 n12435236404 n13366279778 n13409869834 w1186663891',
    'fuel': 'n2628607686 w526493874 w898104233 n3052627094 w1081735733 w1189181534 w1189209030 w1506766773',
    'toilets': 'n11345929961 w856663511 w1333533937',
    'parking': 'w894466945 w1560753792 w1099311198 w158138513 w134003280 w1191859893',
    'rest': 'w1335751276 w1335750053 w1502769362',
}
tags = {'charge':'charging_station','fuel':'fuel','toilets':'toilets','parking':'parking','rest':'rest_area'}
ids = {i: k for k, group in selected.items() for i in group.split()}
path = pathlib.Path(sys.argv[1])
checked = datetime.date.fromisoformat(sys.argv[2]).isoformat()
digest = hashlib.sha256(path.read_bytes()).hexdigest()
if digest != 'f158b36bd843fee6a1e2923bb3983bc34ca8e78bd10965363be0e15cc5216a71':
    raise ValueError('Review new source and allowlist before changing the pinned digest')
data = {'type':'FeatureCollection','enabled':True,'categories':dict.fromkeys(selected,True),
        'source':source,'sha256':digest,'attribution':'© OpenStreetMap contributors',
        'license':'https://opendatacommons.org/licenses/odbl/1-0/','features':[]}
for obj in osmium.FileProcessor(path).with_locations().with_filter(osmium.filter.IdFilter([int(i[1:]) for i in ids])):
    key = obj.type_str() + str(obj.id)
    if key not in ids:
        continue
    kind = ids.pop(key)
    t = dict(obj.tags)
    name = t.get('name:th') or t.get('name')
    if not name or t.get('highway' if kind=='rest' else 'amenity') != tags[kind] or t.get('access') not in (None,'yes','permissive','public'):
        raise ValueError(key)
    if obj.is_node():
        xy = [obj.location.lon, obj.location.lat]
    else:
        if not obj.is_closed():
            raise ValueError(key)
        # Area midpoint of bounding box, never advertised as an entrance.
        xy = [round((min(v)+max(v))/2,7) for v in zip(*[(n.lon,n.lat) for n in obj.nodes])]
    osm = ('node/' if obj.is_node() else 'way/') + str(obj.id)
    props = dict(osm=osm,category=kind,name=name,checked_at=checked,opening_hours=t.get('opening_hours'),
                 fee=t.get('fee'),access=t.get('access'))
    data['features'].append(dict(type='Feature',geometry=dict(type='Point',coordinates=xy),properties=props))
if ids:
    raise ValueError(ids)
print(json.dumps(data,ensure_ascii=False,indent=2))
