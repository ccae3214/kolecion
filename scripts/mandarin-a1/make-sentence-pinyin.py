#!/usr/bin/env python3
"""把 scripts/mandarin-a1/sentences/*.txt（詞 | 中文句子 | English | Filipino）加上拼音，
輸出 scripts/mandarin-a1/practice-sentences.json，供 build-mandarin-a1-vocabulary.mjs 使用。

拼音規則（與課程其他單元一致）：
  - 先用 jieba 斷詞（課程詞彙表裡的詞都加進詞典）；課程詞彙表裡有的詞一律用課程的拼音
    （台灣讀音、輕聲、大小寫都照課程），其他詞用 pypinyin；
  - 變調：不 → bú/bù、一 → yī/yí/yì（不寫三聲變調，和課程一致）；量詞「個」輕聲 ge，
    「這個／那個／哪個」連寫（zhège），「下個月」等分開寫（xià ge yuè）；
  - 數字：一百 → yìbǎi、五十 → wǔshí、三十二 → sānshí'èr；第二 → dì-èr；一一九 → yī yī jiǔ；
  - 詞與詞之間空一格，標點照中文轉成英文標點，「」轉成 “ ”，a/o/e 開頭的音節前加 '。
需要：pip install pypinyin jieba。產生後會逐句驗證：每個詞的課程拼音一定要出現在句子的拼音裡。
"""
import glob, json, os, re, sys, unicodedata, urllib.request
from pypinyin import pinyin, Style
import jieba

ROOT = __file__.rsplit('/scripts/', 1)[0]
# jieba 內建字典是簡體；斷詞用繁體字典（第一次執行會自動下載，存在 .cache，不進 git）
DICT = f'{ROOT}/scripts/mandarin-a1/.cache/dict.txt.big'
if not os.path.exists(DICT):
    os.makedirs(os.path.dirname(DICT), exist_ok=True)
    urllib.request.urlretrieve('https://raw.githubusercontent.com/fxsjy/jieba/master/extra_dict/dict.txt.big', DICT)
jieba.set_dictionary(DICT)
master = json.load(open(f'{ROOT}/content/mandarin-a1/vocabulary-master.json', encoding='utf-8'))
VOCAB = {}
for v in master['vocabulary']:
    VOCAB.setdefault(v['zh'], v['pinyin'])
for w in VOCAB:
    if len(w) > 1: jieba.add_word(w, freq=20000)
PROPER = {'台灣': 'Táiwān', '台北': 'Táiběi', '台中': 'Táizhōng', '日本': 'Rìběn', '菲律賓': 'Fēilǜbīn',
          '安娜': 'Ānnà', '瑪麗亞': 'Mǎlìyà', '王': 'Wáng', '陳': 'Chén'}
# 不在課程詞彙表、但 pypinyin 預設讀音和台灣不同（或需要輕聲）的詞
CLASSIFIERS = set('條張本杯瓶件顆包份間隻位家根匹碗個台塊')
SPLIT = {'從前': ['從', '前'], '吃完飯': ['吃完', '飯'], '吞下去': ['吞', '下去'], '往前走': ['往', '前', '走'], '看不懂': ['看', '不懂'], '幫幫我': ['幫幫', '我'], '洗乾淨': ['洗', '乾淨']}
OVERRIDE = {'覺得': 'juéde', '仔細': 'zǐxì', '路上': 'lùshang', '垃圾': 'lèsè', '這個': 'zhège', '那個': 'nàge', '哪個': 'nǎge', '一般': 'yìbān',
            '東西': 'dōngxi', '裡面': 'lǐmiàn', '那裡': 'nàlǐ', '這裡': 'zhèlǐ', '桌上': 'zhuōshàng'}
PUNCT = {'，': ',', '。': '.', '？': '?', '！': '!', '：': ':', '、': ',', '；': ';', '「': '“', '」': '”', '（': '(', '）': ')'}
NUMCH = set('零一二兩三四五六七八九十百千萬')
DIGITS = set('零一二三四五六七八九十')  # 後面接這些字的「一」是數字（yī）；百千萬不算（一百 yìbǎi）
VOWELS = 'aeiouüāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ'
HAN = re.compile(r'[\u4e00-\u9fff]')

def tone_of(syllable):
    marks = {'\u0304': 1, '\u0301': 2, '\u030c': 3, '\u0300': 4}
    for ch in unicodedata.normalize('NFD', syllable):
        if ch in marks: return marks[ch]
    return 0

def first_syllable_tone(py):
    m = re.match(rf"[^{VOWELS}]*[{VOWELS}]+", py)
    return tone_of(m.group(0)) if m else 0

def join_syllables(sy):
    out = ''
    for i, s in enumerate(sy):
        out += ("'" if i and re.match(r'[aeoāáǎàēéěèōóǒò]', s) and out[-1:].isalpha() else '') + s
    return out

def char_py(word):
    """用詞語境取得每個字的拼音（pypinyin）。"""
    return [x[0] for x in pinyin(word, style=Style.TONE)]

def numeral_words(run):
    return re.findall(r'[一二兩三四五六七八九]?[千百萬]|[一二三四五六七八九]?十[一二三四五六七八九]?|[零一二兩三四五六七八九]', run)

def segment(zh):
    """回傳 [('p'/'w'/'o', 中文)]。先把數字（一百、二零三、第二）和課程詞彙表裡的詞切出來，
    其餘用 jieba（HMM 關閉）斷詞；代名詞、助動詞和後面的動詞分開寫（wǒ yào qù）。"""
    lex = sorted([w for w in VOCAB if len(w) > 1] + list(OVERRIDE) + list(PROPER), key=len, reverse=True)
    items, plain, i = [], '', 0
    def flush():
        nonlocal plain
        if not plain: return
        for w in jieba.cut(plain, HMM=False):
            if w in PUNCT: items.append(('p', w)); continue
            if not HAN.search(w):
                for ch in w: items.append(('o', ch))
                continue
            if w in SPLIT: items.extend(('w', x) for x in SPLIT[w]); continue
            # 數字／幾／每 + 量詞 + 名詞：量詞和名詞分開寫（yì bēi shuǐ、yì běn shū）
            if (len(w) >= 2 and w[0] in CLASSIFIERS and w not in VOCAB and items and items[-1][0] == 'w'
                    and all(c in NUMCH or c in '幾每這那哪' for c in items[-1][1])):
                items.extend([('w', w[0]), ('w', w[1:])]); continue
            if w not in VOCAB and len(w) > 1:
                if w[-1] == '我' and len(w) <= 3: items.extend([('w', w[:-1]), ('w', '我')]); continue
                if w[0] in '把請太先再別' and w not in OVERRIDE: items.extend([('w', w[0]), ('w', w[1:])]); continue
                if w[0] == '很' and w != '很多': items.extend([('w', '很'), ('w', w[1:])]); continue
                if w[0] in '我你他她' and w not in ('我們', '你們', '他們'): items.extend([('w', w[0]), ('w', w[1:])]); continue
                if w in ('這是', '那是'): items.extend([('w', w[0]), ('w', w[1:])]); continue
                if w[0] == '不' and w not in OVERRIDE: items.extend([('w', '不'), ('w', w[1:])]); continue
                if w[0] in '這那哪' and len(w) == 2 and w[1] in CLASSIFIERS and w[1] != '個': items.extend([('w', w[0]), ('w', w[1])]); continue
                if w[0] in '要想會能' and len(w) == 2 and w not in ('想念',): items.extend([('w', w[0]), ('w', w[1:])]); continue
            items.append(('w', w))
        plain = ''
    while i < len(zh):
        hit = next((w for w in lex if zh.startswith(w, i)), None)
        if hit:
            flush(); items.append(('w', hit)); i += len(hit); continue
        c = zh[i]
        if c in NUMCH and not (c == '一' and zh[i:i + 1] in ('',)):
            j = i
            while j < len(zh) and zh[j] in NUMCH: j += 1
            run = zh[i:j]
            # 這些詞裡的「一」不是數字：一起、一下、一點、一些、一樣、一邊、一定
            keep = next((w for w in ('一起', '一下', '一點', '一些', '一樣', '一邊', '一定') if zh.startswith(w, i)), None)
            if keep: flush(); items.append(('w', keep)); i += len(keep); continue
            flush()
            if plain == '' and items and items[-1] == ('w', '第'): items.pop(); items.append(('w', '第' + run))
            else:
                for n in numeral_words(run): items.append(('w', n))
            i = j; continue
        if c == '第':
            flush(); items.append(('w', '第')); i += 1; continue
        plain += c; i += 1
    flush()
    return items

def build_sentence(zh, target):
    """以這句要教的詞（target）為界線切開再分別轉拼音，確保目標詞一定用課程的拼音。"""
    i = zh.find(target)
    if i < 0 or target in ('一', '不', '個') or target not in VOCAB:
        return build(zh)
    plain = build(zh)
    if norm(VOCAB[target]) in norm(render(plain)):
        return plain  # 一般情況：整句直接轉，目標詞的課程拼音自然出現
    return (build(zh[:i], '', VOCAB[target]) + [{'zh': target, 'py': VOCAB[target], 'kind': 'w'}]
            + build(zh[i + len(target):], target[-1:], None))

def build(zh, before='', after_py=None):
    if not zh: return []
    items = segment(zh)
    toks = []  # dict(zh, py, kind)
    for i, (kind, w) in enumerate(items):
        if kind == 'p': toks.append({'zh': w, 'py': PUNCT[w], 'kind': 'p'}); continue
        if kind == 'o': toks.append({'zh': w, 'py': w, 'kind': 'o'}); continue
        prev_w = items[i - 1][1] if i else ''
        if w in PROPER: toks.append({'zh': w, 'py': PROPER[w], 'kind': 'w'}); continue
        if w.startswith('第') and len(w) > 1 and all(c in NUMCH for c in w[1:]):
            toks.append({'zh': w, 'py': 'dì-' + join_syllables(char_py(w[1:])), 'kind': 'w'}); continue
        if w in OVERRIDE: toks.append({'zh': w, 'py': OVERRIDE[w], 'kind': 'w'}); continue
        if w in VOCAB and w not in ('不', '一', '個'): toks.append({'zh': w, 'py': VOCAB[w], 'kind': 'w'}); continue
        toks.append({'zh': w, 'py': None, 'kind': 'f'})  # 之後處理
    # 第二步：fallback 詞（含不／一／個要看後面的聲調）
    def next_tone(k):
        for t in toks[k + 1:]:
            if t['kind'] == 'o': continue
            if t['kind'] == 'p': return None
            py = t['py'] if t['py'] is not None else char_py(t['zh'][0])[0]
            if t['zh'][0] == '不': return 4  # 不 + 不 少見，粗略
            return first_syllable_tone(py)
        return first_syllable_tone(after_py) if after_py else None
    out = []
    for k, t in enumerate(toks):
        if t['kind'] != 'f': out.append(t); continue
        w = t['zh']
        base = char_py(w)
        syl, split_after = [], []
        for j, c in enumerate(w):
            nxt_in_word = base[j + 1] if j + 1 < len(w) else None
            if c == '不':
                tone = first_syllable_tone(nxt_in_word) if nxt_in_word else next_tone(k)
                syl.append('bú' if tone == 4 else 'bù')
            elif c == '個':
                prev_c = w[j - 1] if j else (toks[k - 1]['zh'][-1:] if k else before[-1:])
                syl.append('gè' if (j + 1 < len(w) and w[j + 1] == '人' and prev_c not in NUMCH and prev_c not in '這那哪每') else 'ge')
            elif c == '一':
                tone = first_syllable_tone(nxt_in_word) if nxt_in_word else next_tone(k)
                nxt_c = w[j + 1] if j + 1 < len(w) else (toks[k + 1]['zh'][:1] if k + 1 < len(toks) else '')
                if j + 1 >= len(w) and k + 1 >= len(toks) and after_py: nxt_c = 'X'
                prev_c = w[j - 1] if j else (toks[k - 1]['zh'][-1:] if k else before[-1:])
                number = tone is None or nxt_c in DIGITS or prev_c in NUMCH or prev_c == '第'
                syl.append('yī' if number else ('yí' if tone == 4 else 'yì'))
            else: syl.append(base[j])
        # 「個」在 下／上／每／幾／數字 之後要和前一個詞分開寫（xià ge yuè）；這／那／哪 之後連寫（zhège）
        if '個' in w and not re.search(r'[這那哪]個', w):
            parts, cur = [], []
            for c, s in zip(w, syl):
                if c == '個':
                    if cur: parts.append(cur); cur = []
                    parts.append([s])
                else: cur.append(s)
            if cur: parts.append(cur)
            for p in parts: out.append({'zh': '', 'py': join_syllables(p), 'kind': 'w'})
        else:
            out.append({'zh': w, 'py': join_syllables(syl), 'kind': 'w'})
    return out

def render(tokens):
    s = ''
    for t in tokens:
        py, kind = t['py'], t['kind']
        if kind == 'p':
            if py == '“': s = s.rstrip(' ') + ' “'
            elif py == '”': s = s.rstrip(' ') + '”' + ' '
            else: s = s.rstrip(' ') + py + ' '
        elif kind == 'o': s += py
        else: s += py + ' '
    s = re.sub(r'\s+', ' ', s).strip()
    s = re.sub(r'(?<=[,.?!:;])(?=[A-Za-z“])', ' ', s)
    s = re.sub(r'([.?!] )([a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ])', lambda m: m.group(1) + m.group(2).upper(), s)
    return (s[:1].upper() + s[1:]) if s else s

def norm(s):
    return re.sub(r"[^a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüɑ]", '', unicodedata.normalize('NFC', s.lower()))

def main():
    rows, problems = [], []
    for path in sorted(glob.glob(f'{ROOT}/scripts/mandarin-a1/sentences/*.txt')):
        for line in open(path, encoding='utf-8').read().split('\n'):
            if not line.strip(): continue
            parts = line.split(' | ')
            assert len(parts) == 4, line
            word, zh, en, tl = parts
            py = render(build_sentence(zh, word))
            hanzi = len(HAN.findall(zh))
            syl = len(re.findall(r"[a-zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüɑ]+", unicodedata.normalize('NFC', re.sub(r"'", ' ', py.lower()))))
            if word not in zh: problems.append(('missing word', word, zh))
            if word in VOCAB and word not in ('一', '不', '個') and norm(VOCAB[word]) not in norm(py): problems.append(('vocab pinyin', word, zh, VOCAB[word], py))
            rows.append({'word': word, 'zh': zh, 'pinyin': py, 'en': en, 'tl': tl})
    json.dump(rows, open(f'{ROOT}/scripts/mandarin-a1/practice-sentences.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'{len(rows)} sentences, {len(problems)} problems')
    for p in problems: print(' ', p)
    return 1 if problems else 0

if __name__ == '__main__':
    sys.exit(main())
