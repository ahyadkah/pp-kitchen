# -*- coding: utf-8 -*-
# Ritmo: меню, техкарты и рецепты — узбекча (кирилл) нусхаси. Маълумотлар — русча PDF дан (parse.py → data.json).
import json, re, html, sys
HERE = __import__('os').path.dirname(__import__('os').path.abspath(__file__))
sys.path.insert(0, HERE)
from st1 import ST1
from st2 import ST2
from words import PROD, GROUP, DESC, WD, MEAL, MEALS, TECH, PREP_HELP, TITLE_FIX

D = json.load(open(f'{HERE}/data.json'))
STEPS_RU = json.load(open(f'{HERE}/steps_ru.json'))
ST = ST1 + ST2
assert len(ST) == len(STEPS_RU) == 210, (len(ST), len(STEPS_RU))
STEP = dict(zip(STEPS_RU, ST))
TITLES = json.load(open(f'{HERE}/titles_auto.json'))
for k, v in TITLES.items():
    for a, b in TITLE_FIX: v = v.replace(a, b)
    TITLES[k] = v

esc = lambda s: html.escape(str(s))
FOOT_TXT = 'Ritmo · меню, техкарталар ва рецептлар · 2026 йил декабрь'
def foot(i): return f'<div class="foot"><span>{FOOT_TXT}</span><span>{i}</span></div>'
def qty(s): return s.replace('шт.', 'та')
WDL = ['душанба', 'сешанба', 'чоршанба', 'пайшанба', 'жума', 'шанба', 'якшанба']

dishes = D['dishes']
page_of = {}
for i, d in enumerate(dishes):
    if i < 70: page_of[(i // 5 + 1, i % 5)] = d['page']

out = []
# ---------- 1. муқова ----------
toc = [('Ошпазнинг кун тартиби ва рационлар', 2), ('Асосий усуллар', 3), ('Меню, 1-ҳафта', 4), ('Меню, 2-ҳафта', 5),
       ('Техкарталар ва рецептлар, 1–14-кунлар', 6), ('Алмаштириш учун захира таомлар', 76), ('Тайёрламалар', 81),
       ('Маҳсулотлар: нима сотиб олиш ва калорияси', 82)]
rows = ''.join(f'<tr><td>{esc(a)}</td><td class="r">{b}</td></tr>' for a, b in toc)
out.append(f'''<section class="page cover">
<div class="brand">Ritmo</div><h1>14 кунлик меню,<br>техкарталар ва рецептлар</h1>
<p class="lead">Ritmo Balance рациони, кунига ўртача 1529 ккал: оқсил 113 г, ёғ 50 г, углевод 152 г. 2026 йил, декабрь.</p>
<h2>Мундарижа</h2><table class="toc">{rows}</table>
<h2>Қандай фойдаланилади</h2>
<ul><li>Ҳар бир таом — алоҳида саҳифада: тепада техкарта, пастда босқичма-босқич тайёрлаш. Саҳифалар кунлар бўйича, кун ичида эса нонуштадан кечки овқатгача жойлашган.</li>
<li>Граммлар — Ritmo Balance рационининг бир порцияси ва бирданига 10 порция учун соф вазн (нетто). Ёрма ва дуккаклилар — қуруқ ҳолда, сабзавот ва мевалар — тозаланган ҳолда.</li>
<li>Бошқа рационлар учун граммлар 2-саҳифадаги коэффициентлар бўйича қайта ҳисобланади. Кунлик аниқ миқдорни дастур «Ошхона топшириғи»да ҳисоблайди.</li>
<li>Туз, зираворлар, саримсоқ ва лимон — дидга кўра, граммларга кирмайди.</li>
<li>Товуқ, курка ва уларнинг қиймаси ўртасида 74 °C бўлганда, мол гўшти қиймаси эса 72 °C да тайёр бўлади. Игнасимон термометр билан текширинг.</li></ul>
{foot(1)}</section>''')

# ---------- 2. кун тартиби ----------
routine = [
 '14:00 гача — эртанги буюртмалар рўйхатини солиштириб, порцияларни ҳисобланг: ҳар бир турдаги рационлар сони. Дастур «Ошхона» саҳифасида уларни Ritmo Balance порцияларига ўзи қайта ҳисоблайди. Эртанги гўшт ва паррандани музлатгичдан совутгичга ўтказинг.',
 'Пиширишни бошлаш — духовкани 200 °C га ёқинг, ёрма ва дуккаклиларни қайнатишга қўйинг. Энг узоқ пишадиганлари (палов, димланган мол гўшти, лавлаги) биринчи қўйилади.',
 'Ёрмалар қайнаётганда — духовка ва салатлар учун сабзавотларни тўғранг, қиймани қоринг, товуқни маринадланг.',
 'Оқсил — духовкада ёки буғда пиширинг. Игнасимон термометр билан ўртасини текширинг: товуқ, курка ва уларнинг қиймаси — камида 74 °C, мол гўшти қиймаси — 72 °C.',
 'Нонушталар — запеканка, фриттата ва шакшукани оқсилдан кейин духовкага қўйинг. Тунги сули бўтқасини энг охирида банкаларга йиғинг.',
 'Совутиш — барча иссиқ таомни патнисларга юпқа қатлам қилиб ёйинг. 1–2 соат ичида у совутгич ҳароратигача совиши керак. Таом иссиқ бўлса, қопқоқ билан ёпманг.',
 'Қадоқлаш — техкартадаги вазн бўйича: ёрма, кейин оқсил, кейин сабзавотлар. Соуслар, гранола ва аччиқ-чучукни кичик алоҳида контейнерларга (30–50 мл) солинг, шунда ҳеч нарса ивиб қолмайди. Ҳар бир контейнерда — ёрлиқ.',
 '19:00 гача — пакетларни мижозлар бўйича йиғиб, совутувчи элементлар солинган термосумкаларга жойланг. Ҳар бир таомдан суткалик намуна олиб, 48 соат сақланг.',
]
mult = [('Ritmo Start', '1 000', '×0,74', 'пешин тамаддисисиз'), ('Ritmo Lite', '1 250', '×0,93', 'пешин тамаддисисиз'),
        ('Ritmo Balance', '1 500', '×1', 'барча 5 маҳал'), ('Ritmo Standard', '1 750', '×1,17', 'барча 5 маҳал'),
        ('Ritmo Pro', '2 000', '×1,33', 'барча 5 маҳал'), ('Ritmo Max', '2 250', '×1,5', 'барча 5 маҳал'),
        ('Ritmo Ultra', '2 500', '×1,67', 'барча 5 маҳал')]
rows = ''.join(f'<tr><td>{a}</td><td class="r">{b}</td><td class="r">{c}</td><td>{e}</td></tr>' for a, b, c, e in mult)
lis = ''.join(f'<li>{esc(x)}</li>' for x in routine)
out.append(f'''<section class="page"><div class="kicker">Ишни бошлашдан олдин</div><h1>Ошпазнинг кун тартиби</h1>
<p>10 та рационга тахминан 4 соат кетади: 3 соат пишириш ва 1 соат совутиш ҳамда қадоқлаш. Бугун тайёрлаймиз — мижоз эртага ейди.</p>
<ol class="steps">{lis}</ol>
<h2>Рационлар: граммларни нечага кўпайтириш</h2>
<table class="grid"><colgroup><col style="width:29%"><col style="width:13%"><col style="width:17%"><col></colgroup><tr><th>Рацион</th><th class="r">Ккал</th><th class="r">Граммлар</th><th>Қайси маҳаллар</th></tr>{rows}</table>
<p class="note">Коэффициентларни дастур «Созламалар»даги калориялардан ўзи ҳисоблайди. Агар у ердаги калориялар ўзгарса, кунлик аниқ граммлар — «Ошхона топшириғи»да.</p>
{foot(2)}</section>''')

# ---------- 3. асосий усуллар ----------
rows = ''.join(f'<tr><td class="b">{esc(u)}</td><td>{esc(t)}</td></tr>' for _, u, t in TECH)
out.append(f'''<section class="page"><div class="kicker">Бутун менюда такрорланади</div><h1>Асосий усуллар</h1>
<p>Рецептларда улар қисқача номланган: «гречка — асосий усулда», «духовкада пиширилган товуқ». Таом саҳифасида керакли усул пастдаги рамкада такрорланади.</p>
<table class="grid tech">{rows}</table>
{foot(3)}</section>''')

# ---------- 4–5. меню ----------
for wk, days in ((1, range(1, 8)), (2, range(8, 15))):
    hdr = ''.join(f'<th>{x}</th>' for x in MEALS)
    body = ''
    for d in days:
        cells = ''
        for m in range(5):
            dd = dishes[(d - 1) * 5 + m]
            cells += f'<td>{esc(TITLES[dd["title"]])} <span class="pg">{dd["page"]}-бет</span></td>'
        wdname, kc, bju = D['week'][str(d)]
        body += f'<tr><td class="day"><b>{d}-кун</b><br>{WDL[(d - 1) % 7]}</td>{cells}<td class="r kc">{kc}<br><span>{bju}</span></td></tr>'
    out.append(f'''<section class="page land"><div class="kicker">Ritmo Balance рациони</div><h1>Меню, {wk}-ҳафта</h1>
<table class="grid menu"><tr><th>Кун</th>{hdr}<th class="r">ккал<br>О/Ё/У</th></tr>{body}</table>
<p class="note">Таом ёнида — унинг техкартаси ва рецепти жойлашган саҳифа. 14-кундан кейин меню бошидан бошланади.</p>
{foot(3 + wk)}</section>''')

# ---------- 6–80. таомлар ----------
HELP = [(r, u, t) for r, u, t in TECH] + PREP_HELP
for d in dishes:
    k = d['kicker'].split(' · ')
    if k[0].startswith('ДЕНЬ'):
        n = k[0].split()[1]
        kicker = f'{n}-кун · {WD[k[1]]} · <b>{MEAL[k[2]]}</b>'
    else:
        kicker = f'Захира таом · <b>{MEAL[k[1]]}</b>'
    m = re.search(r'(\d+) ккал · белки (\d+) г · жиры (\d+) г · углеводы (\d+) г', d['badge'])
    kc, p, f, c = m.groups()
    rows = ''
    for r in d['rows']:
        rows += f'<tr><td>{esc(PROD[r[0]])}</td><td class="r">{qty(r[1])}</td><td class="r">{qty(r[2])}</td>' + ''.join(f'<td class="r">{v}</td>' for v in r[3:]) + '</tr>'
    t = d['tot']
    rows += f'<tr class="tot"><td>Жами, 1 порция</td><td class="r">{t[1]}</td><td></td>' + ''.join(f'<td class="r">{v}</td>' for v in t[2:]) + '</tr>'
    steps = ''.join(f'<li>{esc(STEP[s])}</li>' for s in d['steps'])
    help_html = ''
    if d['help']:
        found = sorted((d['help'].find(r + '.'), u, tx) for r, u, tx in HELP if (r + '.') in d['help'])
        assert found, d['help']
        help_html = '<div class="help"><div class="ht">Бу таом учун асосий усуллар</div>' + ''.join(f'<p><b>{esc(u)}.</b> {esc(tx)}</p>' for _, u, tx in found) + '</div>'
    out.append(f'''<section class="page dish"><div class="kicker">{kicker}</div><h1>{esc(TITLES[d["title"]])}</h1>
<div class="badge">1 порция Ritmo Balance: {kc} ккал · оқсил {p} г · ёғ {f} г · углевод {c} г</div>
<h2>Техкарта</h2>
<table class="grid tk"><tr><th>Маҳсулот</th><th class="r">1 порция</th><th class="r">10 порция</th><th class="r">ккал</th><th class="r">О, г</th><th class="r">Ё, г</th><th class="r">У, г</th></tr>{rows}</table>
<h2>Қандай тайёрланади</h2><ol class="steps">{steps}</ol>
{help_html}
{foot(d["page"])}</section>''')

# ---------- 81. тайёрламалар ----------
prep = [('Шакарсиз гранола', 'Сули ёрмаси, майдаланган ёнғоқ, асал, долчин ва бир қошиқ ёғ. 160 °C да 20–25 дақиқа пиширинг, икки марта аралаштиринг', 'Шиша банка, 2 ҳафтагача', '1-ҳафта: ёрма 550 г, ёнғоқ 130 г, асал 100 г'),
        ('Энергетик шарчалар', 'Ўрик қоқиси, ёнғоқ, сули ёрмаси ва какао — блендерга, 15 г лик шарчалар думалоқланг', 'Совутгич, 5 суткагача', '1-ҳафта: 30 та'),
        ('Терияки соуси', 'Соя соуси, сув ва асал 3:1:1, саримсоқ; 3–4 дақиқа қайнатиб қуюлтиринг. Кунжут — тортишда', 'Совутгич, 5 суткагача', '1-ҳафта: 5-кун учун; 2-ҳафта: поке учун соус, 8-кун'),
        ('Қатиқли соус', 'Қатиқ, майдаланган кўкат, саримсоқ, туз', 'Совутгич, 48 соатгача', 'Кунлик меню бўйича, тахминан 300 г'),
        ('Тунги сули бўтқаси', 'Кечқурун банкаларга ёрма, сут, йогурт ва меваларни солинг; эрталабгача қайнатмасдан тайёр бўлади', 'Совутгич, 24 соатгача', '2 ва 10-кунлар'),
        ('Биточкалар учун ловия', 'Кечаси ивитиб, тузсиз 50–60 дақиқа қайнатинг, охирида тузланг', 'Совутгич, 3 суткагача', '2-ҳафта: 350 г қуруқ, 11-кун'),
        ('Унсиз пишириқлар', 'Маффин ва сабзи торти: ёрмани майдаланг, буғдой уни қўшманг. Бир кун олдин 180 °C да пиширинг, панжарада совутинг', 'Совутгич, 48 соатгача; торт креми — алоҳида', 'Маффинлар, 4-кун — 20 та; сабзи торти, 13-кун — 20×30 см қолип')]
rows = ''.join(f'<tr><td class="b">{esc(a)}</td><td>{esc(b)}</td><td>{esc(c)}</td><td>{esc(e)}</td></tr>' for a, b, c, e in prep)
out.append(f'''<section class="page"><div class="kicker">Олдиндан тайёрланади</div><h1>Тайёрламалар</h1>
<p>Гранола ва шарчаларни ошпаз циклнинг биринчи ҳафтасида, ловия ва соусларни — керакли кундан бир-икки кун олдин, унсиз пишириқларни эса бир кун олдин тайёрлайди. Ҳажмлар — 10 та рацион учун.</p>
<table class="grid prep"><tr><th>Тайёрлама</th><th>Қандай тайёрланади</th><th>Сақлаш</th><th>Қанча</th></tr>{rows}</table>
<p class="note">Боуллар учун ёрмалар пишириш куни қайнатилади ва юпқа қатлам қилиб тез совутилади: қайнатилган гуручни бошқа таомлардан узоқроқ иссиқда сақлаб бўлмайди.</p>
{foot(81)}</section>''')

# ---------- 82–83. маҳсулотлар ----------
# гуруҳ сарлавҳаси саҳифа охирида ёлғиз қолмасин: сарлавҳа ва биринчи икки қатор — битта бўлинмас tbody
body = ''; chunk = []; first = False
def flush():
    global body, chunk
    if chunk: body += '<tbody class="keep">' + ''.join(chunk[:3]) + '</tbody>' + (('<tbody>' + ''.join(chunk[3:]) + '</tbody>') if chunk[3:] else '')
    chunk = []
for p in D['prods']:
    if 'group' in p: flush(); chunk.append(f'<tr class="grp"><td colspan="6">{esc(GROUP[p["group"]])}</td></tr>'); continue
    kcal, bju, w1, w2 = p['nums']
    chunk.append(f'<tr><td class="b">{esc(PROD[p["name"]])}</td><td>{esc(DESC[p["name"]])}</td><td class="r">{kcal}</td><td class="r">{bju}</td><td class="r">{qty(w1)}</td><td class="r">{qty(w2)}</td></tr>')
flush()
out.append(f'''<section class="page flow"><div class="kicker">Харид учун</div><h1>Маҳсулотлар: нима сотиб олиш ва калорияси</h1>
<p>Калория ва О/Ё/У (оқсил, ёғ, углевод) — маҳсулотнинг техкарталарда тортиладиган ҳолатидаги 100 г учун. Миқдор — 10 та Ritmo Balance рациони учун, соф вазн: сабзавот ва меваларни тозалашга 15–20% қўшинг. Нархлар ва куннинг таннархи «Ritmo — маҳсулот нархлари ва таннарх» жадвалида юритилади.</p>
<table class="grid prod"><thead><tr><th>Маҳсулот</th><th>Нима сотиб олиш</th><th class="r">ккал</th><th class="r">О/Ё/У</th><th class="r">1-ҳафта, кг</th><th class="r">2-ҳафта, кг</th></tr></thead>{body}</table>
</section>''')

CSS = open(f'{HERE}/style.css').read() + '\ntable.prod tbody.keep { break-inside: avoid; }\n'
doc = ('<!doctype html><html lang="uz-Cyrl"><head><meta charset="utf-8"><title>Ritmo — меню, техкарталар ва рецептлар</title><style>'
       + CSS + '</style></head><body>' + ''.join(out) + '</body></html>')
open(f'{HERE}/book_uz.html', 'w').write(doc)
print('sections:', len(out))
