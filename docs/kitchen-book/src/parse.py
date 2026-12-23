import fitz, json, re
HERE = __import__('os').path.dirname(__import__('os').path.abspath(__file__))
d = fitz.open(__import__('os').path.join(HERE, '..', 'Ritmo — меню, техкарты и рецепты.pdf'))
def lines(pn):
    out = []
    for b in d[pn].get_text('dict')['blocks']:
        for l in b.get('lines', []):
            t = ''.join(s['text'] for s in l['spans']).strip()
            if t: out.append({'x': l['bbox'][0], 'y': l['bbox'][1], 'x2': l['bbox'][2], 't': t, 'bold': 'Bold' in l['spans'][0]['font'] or 'e3 (' in l['spans'][0]['font']})
    return sorted(out, key=lambda r: (round(r['y']), r['x']))
def rowsby(ls, tol=3):
    rows = []
    for l in sorted(ls, key=lambda r: r['y']):
        if rows and abs(rows[-1][0]['y'] - l['y']) <= tol: rows[-1].append(l)
        else: rows.append([l])
    return [sorted(r, key=lambda z: z['x']) for r in rows]
dishes = []
for pn in range(5, 80):
    L = [l for l in lines(pn) if l['y'] < 790]
    kicker = L[0]['t']
    by = next(i for i, l in enumerate(L) if l['t'].startswith('1 порция'))
    title = ' '.join(l['t'] for l in L[1:by])
    badge = L[by]['t']
    ih = next(i for i, l in enumerate(L) if l['t'] == 'ПРОДУКТ')
    it = next(i for i, l in enumerate(L) if l['t'] == 'Итого на порцию')
    hy, ty = L[ih]['y'], L[it]['y']
    trows = rowsby([l for l in L if hy + 5 < l['y'] < ty - 3])
    rows = []
    for r in trows:
        name = ' '.join(z['t'] for z in r if z['x'] < 200)
        vals = [z['t'] for z in r if z['x'] >= 200]
        assert len(vals) == 6, (pn, r)
        rows.append([name] + vals)
    tot = [z['t'] for z in rowsby([l for l in L if abs(l['y'] - ty) < 3])[0]]
    ic = next(i for i, l in enumerate(L) if l['t'] == 'КАК ГОТОВИТЬ')
    ihl = next((i for i, l in enumerate(L) if l['t'] == 'БАЗОВЫЕ ТЕХНИКИ К ЭТОМУ БЛЮДУ'), None)
    endy = L[ihl]['y'] if ihl else 9999
    sl = [l for l in L if l['y'] > L[ic]['y'] + 5 and l['y'] < endy - 3]
    nums = [l for l in sl if l['x'] < 60]
    txt = sorted([l for l in sl if l['x'] >= 60], key=lambda l: l['y'])
    steps = []
    prev = None
    for l in txt:
        if prev is None or l['y'] - prev > 19: steps.append(l['t'])
        else: steps[-1] += ' ' + l['t']
        prev = l['y']
    assert len(steps) == len(nums), (pn, len(steps), len(nums), steps)
    helpt = ' '.join(l['t'] for l in L[ihl + 1:]) if ihl else ''
    dishes.append({'page': pn + 1, 'kicker': kicker, 'title': title, 'badge': badge, 'rows': rows, 'tot': tot, 'steps': steps, 'help': helpt})
# недели: итоги дня
week = {}
for pn in (3, 4):
    t = d[pn].get_text()
    for m in re.finditer(r'День (\d+)\n(\S+)[\s\S]*?\n(\d{4})\n(\d+/\d+/\d+)', t):
        week[int(m.group(1))] = [m.group(2), m.group(3), m.group(4)]
# продукты
prods = []
for pn in (81, 82):
    L = [l for l in lines(pn) if l['y'] < 790]
    hdr = [l for l in L if l['t'] == 'ПРОДУКТ'][0]['y']
    L = [l for l in L if l['y'] > hdr + 5]
    anchors = sorted([l for l in L if 345 < l['x'] < 380], key=lambda l: l['y'])
    groups = [l for l in L if l['x'] < 60 and l['t'].isupper() and not any(abs(a['y'] - l['y']) < 3 for a in anchors)]
    marks = sorted([('g', g['y'], g) for g in groups] + [('r', a['y'], a) for a in anchors], key=lambda m: m[1])
    for i, (kind, y, l) in enumerate(marks):
        ny = marks[i + 1][1] if i + 1 < len(marks) else 9999
        if kind == 'g': prods.append({'group': l['t']}); continue
        seg = [z for z in L if y - 3 <= z['y'] < ny - 3]
        name = ' '.join(z['t'] for z in sorted(seg, key=lambda z: z['y']) if z['x'] < 140)
        desc = ' '.join(z['t'] for z in sorted(seg, key=lambda z: z['y']) if 140 <= z['x'] < 345)
        nums = [z['t'] for z in sorted([z for z in seg if z['x'] >= 345 and abs(z['y'] - y) < 3], key=lambda z: z['x'])]
        prods.append({'name': name, 'desc': desc, 'nums': nums})
json.dump({'dishes': dishes, 'week': week, 'prods': prods}, open(__import__('os').path.join(HERE, 'data.json'), 'w'), ensure_ascii=False, indent=1)
print(len(dishes), 'dishes;', len(week), 'days;', len([p for p in prods if 'name' in p]), 'products')
for p in prods[:6]: print(p)
print(dishes[1])
