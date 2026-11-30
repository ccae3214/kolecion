"""Mandarin A1 Course (Kolecion) – Unit 1 (發音與聲調 / Bigkas at mga Tono).

Single source of truth for the Filipino-narrated lesson video:
  * slide layout (1280x720 px coordinate space, shared by the PPTX and PNG renderers)
  * Filipino narration, split into segments; each segment names the slide element it
    explains, so the video can highlight that element while the narrator speaks
  * Mandarin practice items with the tone-numbered Pinyin that MOSS-TTS reads
    (tones are the *spoken* tones, i.e. after tone sandhi; the neutral tone has no number, as in pypinyin TONE3)

Content follows scripts/mandarin-a1/units-01-05.mjs (position 1).
"""

W, H = 1280, 720

BG = "0F2747"
CARD = "17386D"
CARD_ALT = "1B3F7A"
ACCENT = "F59E0B"
WHITE = "FFFFFF"
PINYIN = "7DD3FC"
MUTED = "CBD5E1"
SOFT = "94A3B8"
DARK = "0F172A"

UNIT_TITLE_TL = "Yunit 1: Bigkas at mga Tono"
UNIT_TITLE_ZH = "第一單元：發音與聲調"


def L(text, size, color=WHITE, bold=False, align="left"):
    return {"text": text, "size": size, "color": color, "bold": bold, "align": align}


def E(eid, x, y, w, h, lines, fill=CARD, valign="middle", pad=14, border=None):
    return {"id": eid, "box": (x, y, w, h), "lines": lines, "fill": fill,
            "valign": valign, "pad": pad, "border": border}


def header(title_tl, title_zh):
    return [
        E("hdr_brand", 40, 22, 900, 28,
          [L("KOLECION Training Center  ·  Mandarin A1 Course (Kolecion)", 17, ACCENT, True)],
          fill=None, pad=0),
        E("title", 40, 52, 1200, 84,
          [L(title_tl, 36, WHITE, True), L(title_zh, 20, PINYIN)],
          fill=None, valign="top", pad=0),
    ]


def footer(n, total, title=UNIT_TITLE_TL):
    return [E("footer", 40, 682, 1200, 26,
              [L(f"{title}  ·  {n} / {total}", 15, SOFT)], fill=None, pad=0)]


def M(text, pinyin_display, tts, element):
    """Mandarin practice item. `tts` is tone-numbered Pinyin; ' | ' marks a short pause."""
    return {"zh": text, "pinyin": pinyin_display, "tts": tts, "element": element}


def N(element, text):
    return {"kind": "narration", "element": element, "text": text}


def P(item):
    return {"kind": "mandarin", "element": item["element"], "item": item}


def word_card(eid, x, y, w, h, zh, py, tl, note=None):
    lines = [L(zh, 46, WHITE, True, "center"), L(py, 26, PINYIN, False, "center"),
             L(tl, 19, MUTED, False, "center")]
    if note:
        lines.append(L(note, 15, ACCENT, False, "center"))
    return E(eid, x, y, w, h, lines, fill=CARD)


SLIDES = []

# ---------------------------------------------------------------- 1 Cover
SLIDES.append({
    "elements": [
        E("hdr_brand", 40, 22, 900, 28,
          [L("KOLECION Training Center  ·  Mandarin A1 Course (Kolecion)", 17, ACCENT, True)],
          fill=None, pad=0),
        E("badge", 490, 150, 300, 44, [L("TOCFL A1 · CEFR A1 · 10 oras", 19, DARK, True, "center")],
          fill=ACCENT, pad=6),
        E("cover_title", 140, 220, 1000, 170,
          [L(UNIT_TITLE_TL, 54, WHITE, True, "center"), L(UNIT_TITLE_ZH, 34, PINYIN, False, "center")],
          fill=CARD),
        E("cover_sub", 140, 420, 1000, 130,
          [L("Makinig at bigkasin ang mga tono · Basahin ang pinyin", 25, WHITE, False, "center"),
           L("Gamitin ang mga salita at pangungusap sa klase", 25, WHITE, False, "center")],
          fill=CARD_ALT),
    ],
    "segments": [
        N("cover_title", "Maligayang pagdating sa Mandarin A1 Course ng Kolecion Training Center. "
                         "Ito ang unang yunit: Bigkas at mga Tono."),
        N("cover_sub", "Sa yunit na ito, matututo tayong makinig at bumigkas ng mga tono, magbasa ng pinyin, "
                       "at gumamit ng mga simpleng salita at pangungusap sa klase."),
    ],
})

# ---------------------------------------------------------------- 2 Goals
goal_texts = [
    ("goal1", "1. Makilala ang apat na tono at ang neutral na tono"),
    ("goal2", "2. Malaman kung kailan nagbabago ang tono (你好, 不, 一)"),
    ("goal3", "3. Mabasa at maisulat nang tama ang pinyin (ü, kudlit, zh ch sh r)"),
    ("goal4", "4. Magamit ang mga salita at pangungusap sa klase"),
]
SLIDES.append({
    "elements": header("Mga Layunin ng Aralin", "學習目標")
    + [E(eid, 90, 170 + i * 118, 1100, 98, [L(t, 28, WHITE, True)], fill=CARD if i % 2 == 0 else CARD_ALT, pad=28)
       for i, (eid, t) in enumerate(goal_texts)],
    "segments": [
        N("title", "Ito ang apat na layunin ng ating aralin."),
        N("goal1", "Una, makikilala mo ang apat na tono at ang neutral na tono."),
        N("goal2", "Ikalawa, malalaman mo kung kailan nagbabago ang tono kapag magkakasunod ang mga pantig."),
        N("goal3", "Ikatlo, mababasa at maisusulat mo nang tama ang pinyin."),
        N("goal4", "At ikaapat, magagamit mo ang mga salita at pangungusap sa loob ng klase."),
    ],
})

# ---------------------------------------------------------------- 3 Four tones + neutral
tone_cards = [
    ("t1", "媽", "mā", "nanay", "ika-1: mataas, pantay", "ma1",
     "Unang tono: mataas at pantay ang boses, parang kumakanta ng isang mahabang nota. Ang ibig sabihin ay nanay."),
    ("t2", "麻", "má", "abaka", "ika-2: paakyat", "ma2",
     "Ikalawang tono: paakyat ang boses, parang nagtatanong. Ang ibig sabihin ay abaka."),
    ("t3", "馬", "mǎ", "kabayo", "ika-3: pababa, paakyat", "ma3",
     "Ikatlong tono: bumababa muna ang boses, saka umaakyat. Ang ibig sabihin ay kabayo."),
    ("t4", "罵", "mà", "pagalitan", "ika-4: mabilis pababa", "ma4",
     "Ikaapat na tono: mabilis at malakas na pababa, parang nag-uutos. Ang ibig sabihin ay pagalitan."),
    ("t5", "嗎", "ma", "pananong", "neutral: maikli, magaan", "ma",
     "Ang neutral na tono ay maikli at magaan, at walang marka sa pinyin. Ito ay salitang pananong."),
]
els = header("Ang Apat na Tono at ang Neutral na Tono", "四個聲調與輕聲")
segs = [N("title", "Sa Mandarin, nagbabago ang kahulugan ng salita kapag nagbago ang tono. "
                   "Pakinggan ang pantig na ma sa limang tono, at ulitin pagkatapos ng bawat isa.")]
for i, (eid, zh, py, tl, note, tts, narr) in enumerate(tone_cards):
    els.append(word_card(eid, 48 + i * 240, 200, 220, 300, zh, py, tl, note))
    segs += [N(eid, narr), P(M(zh, py, tts, eid))]
els.append(E("tone_tip", 48, 530, 1180, 110,
             [L("Tip: Ang marka sa itaas ng patinig ang nagsasabi ng tono:  ā  á  ǎ  à  a", 25, WHITE, True, "center"),
              L("Walang marka = neutral na tono (的, 嗎, 了)", 21, MUTED, False, "center")],
             fill=CARD_ALT))
segs.append(N("tone_tip", "Tandaan, ang marka sa ibabaw ng patinig ang nagsasabi kung anong tono ito. "
                          "Kapag walang marka, neutral na tono ito."))
SLIDES.append({"elements": els, "segments": segs})

# ---------------------------------------------------------------- 4 Tone drills
row1 = [("tang1", "湯", "tāng", "sabaw", "tang1"), ("tang2", "糖", "táng", "asukal", "tang2"),
        ("tang3", "躺", "tǎng", "humiga", "tang3"), ("tang4", "燙", "tàng", "napakainit", "tang4")]
row2 = [("shu1", "書", "shū", "libro", "shu1"), ("shou2", "熟", "shóu", "luto na", "shou2"),
        ("shui3", "水", "shuǐ", "tubig", "shui3"), ("shui4", "睡", "shuì", "matulog", "shui4")]
els = header("Pagsasanay sa Tono", "聲調練習")
els.append(E("row1_label", 48, 160, 200, 230, [L("Hanay 1", 26, ACCENT, True, "center"),
                                               L("tang", 30, PINYIN, False, "center")], fill=CARD_ALT))
els.append(E("row2_label", 48, 420, 200, 230, [L("Hanay 2", 26, ACCENT, True, "center"),
                                               L("shu / shou / shui", 26, PINYIN, False, "center")], fill=CARD_ALT))
for i, (eid, zh, py, tl, _) in enumerate(row1):
    els.append(word_card(eid, 270 + i * 245, 160, 225, 230, zh, py, tl))
for i, (eid, zh, py, tl, _) in enumerate(row2):
    els.append(word_card(eid, 270 + i * 245, 420, 225, 230, zh, py, tl))
segs = [N("title", "Magsanay tayo. Halos pareho ang tunog ng bawat hanay, pero iba-iba ang tono, kaya iba-iba rin ang kahulugan."),
        N("row1_label", "Sa unang hanay: sabaw, asukal, humiga, at napakainit. Makinig at ulitin.")]
segs += [P(M(zh, py, tts, eid)) for eid, zh, py, _, tts in row1]
segs.append(N("row2_label", "Sa ikalawang hanay: libro, luto na, tubig, at matulog. Makinig at ulitin."))
segs += [P(M(zh, py, tts, eid)) for eid, zh, py, _, tts in row2]
SLIDES.append({"elements": els, "segments": segs})

# ---------------------------------------------------------------- 5 Tone sandhi
els = header("Pagbabago ng Tono", "變調規則")
els += [
    E("rule1", 48, 160, 700, 150,
      [L("Ika-3 + ika-3 na tono", 26, ACCENT, True),
       L("Ang unang pantig ay binibigkas na ika-2 tono,", 21, WHITE),
       L("pero isinusulat pa rin na ika-3.", 21, WHITE)], fill=CARD, valign="top", pad=18),
    E("ex_nihao", 770, 160, 225, 150, [L("你好", 36, WHITE, True, "center"), L("nǐ hǎo", 22, PINYIN, False, "center"),
                                       L("→ ní hǎo", 20, ACCENT, True, "center")], fill=CARD_ALT),
    E("ex_wohenhao", 1005, 160, 225, 150, [L("我很好", 36, WHITE, True, "center"), L("wǒ hěn hǎo", 22, PINYIN, False, "center"),
                                           L("→ wǒ hén hǎo", 20, ACCENT, True, "center")], fill=CARD_ALT),
    E("rule2", 48, 326, 700, 130,
      [L("不 bù → bú", 26, ACCENT, True),
       L("Bago ang ika-4 na tono, ang 不 ay nagiging bú.", 21, WHITE)], fill=CARD, valign="top", pad=18),
    E("ex_bushi", 770, 326, 460, 130, [L("不是", 36, WHITE, True, "center"), L("bú shì", 24, PINYIN, False, "center")],
      fill=CARD_ALT),
    E("rule3", 48, 472, 700, 180,
      [L("一 yī → yí / yì", 26, ACCENT, True),
       L("yí bago ang ika-4 na tono;", 21, WHITE),
       L("yì bago ang ika-1, ika-2 at ika-3;", 21, WHITE),
       L("yī kapag mag-isa, nagbibilang o pang-ilan.", 21, WHITE)], fill=CARD, valign="top", pad=18),
    E("ex_yici", 770, 472, 145, 180, [L("一次", 32, WHITE, True, "center"), L("yí cì", 22, PINYIN, False, "center"),
                                      L("isang beses", 16, MUTED, False, "center")], fill=CARD_ALT),
    E("ex_yitian", 927, 472, 145, 180, [L("一天", 32, WHITE, True, "center"), L("yì tiān", 22, PINYIN, False, "center"),
                                        L("isang araw", 16, MUTED, False, "center")], fill=CARD_ALT),
    E("ex_diyi", 1084, 472, 146, 180, [L("第一", 32, WHITE, True, "center"), L("dì-yī", 22, PINYIN, False, "center"),
                                       L("pang-una", 16, MUTED, False, "center")], fill=CARD_ALT),
]
segs = [
    N("title", "May mga tono na nagbabago kapag magkasunod ang mga pantig. May tatlong mahalagang tuntunin."),
    N("rule1", "Una: kapag magkasunod ang dalawang ikatlong tono, ang unang pantig ay binibigkas na ikalawang tono, "
               "pero sa pinyin, isinusulat pa rin ito na ikatlong tono."),
    P(M("你好", "ní hǎo", "ni2 hao3", "ex_nihao")),
    N("ex_wohenhao", "Sa wo hen hao, ang hen hao ang nagiging ikalawa at ikatlong tono. Ang wo ay nananatiling mababang ikatlong tono."),
    P(M("我很好", "wǒ hén hǎo", "wo3 hen2 hao3", "ex_wohenhao")),
    N("rule2", "Ikalawa: ang bu na ibig sabihin ay hindi, ay nagiging ikalawang tono bago ang ikaapat na tono."),
    P(M("不是", "bú shì", "bu2 shi4", "ex_bushi")),
    N("rule3", "Ikatlo: ang yi na ibig sabihin ay isa. Ikalawang tono ito bago ang ikaapat na tono, "
               "ikaapat na tono bago ang ibang tono, at unang tono kapag mag-isa, nagbibilang, o pang-ilan."),
    P(M("一次", "yí cì", "yi2 ci4", "ex_yici")),
    P(M("一天", "yì tiān", "yi4 tian1", "ex_yitian")),
    P(M("第一", "dì-yī", "di4 yi1", "ex_diyi")),
]
SLIDES.append({"elements": els, "segments": segs})

# ---------------------------------------------------------------- 6 Spelling & initials
els = header("Baybay ng Pinyin at Pagbigkas", "拼音拼寫與發音")
els += [
    E("sp_u", 48, 160, 560, 120, [L("j, q, x, y + ü → isulat na u", 24, ACCENT, True),
                                  L("Bigkas pa rin na ü (nakanguso ang labi)", 20, WHITE)], fill=CARD, pad=18),
    E("sp_qu", 625, 160, 195, 120, [L("去", 36, WHITE, True, "center"), L("qù · pumunta", 19, PINYIN, False, "center")], fill=CARD_ALT),
    E("sp_yu2", 830, 160, 195, 120, [L("魚", 36, WHITE, True, "center"), L("yú · isda", 19, PINYIN, False, "center")], fill=CARD_ALT),
    E("sp_yu3", 1035, 160, 195, 120, [L("雨", 36, WHITE, True, "center"), L("yǔ · ulan", 19, PINYIN, False, "center")], fill=CARD_ALT),
    E("sp_nl", 48, 295, 560, 120, [L("n, l + ü → isulat ang ü", 24, ACCENT, True),
                                   L("Para hindi malito sa nu at lu", 20, WHITE)], fill=CARD, pad=18),
    E("sp_nv", 625, 295, 300, 120, [L("女", 36, WHITE, True, "center"), L("nǚ · babae", 19, PINYIN, False, "center")], fill=CARD_ALT),
    E("sp_lv", 930, 295, 300, 120, [L("綠", 36, WHITE, True, "center"), L("lǜ · berde", 19, PINYIN, False, "center")], fill=CARD_ALT),
    E("sp_apos", 48, 430, 560, 110, [L("Kudlit ( ' ) bago ang a, o, e", 24, ACCENT, True),
                                     L("Ipinapakita kung saan naghihiwalay ang pantig", 20, WHITE)], fill=CARD, pad=18),
    E("sp_wanan", 625, 430, 605, 110, [L("晚安", 36, WHITE, True, "center"), L("wǎn'ān · magandang gabi", 19, PINYIN, False, "center")], fill=CARD_ALT),
    E("sp_curl", 48, 555, 560, 110, [L("zh, ch, sh, r: ibaluktot ang dila", 24, ACCENT, True),
                                     L("z, c, s: huwag ibaluktot", 20, WHITE)], fill=CARD, pad=18),
    E("sp_chi", 625, 555, 300, 110, [L("吃", 36, WHITE, True, "center"), L("chī · kumain", 19, PINYIN, False, "center")], fill=CARD_ALT),
    E("sp_zai", 930, 555, 300, 110, [L("再", 36, WHITE, True, "center"), L("zài · ulit", 19, PINYIN, False, "center")], fill=CARD_ALT),
]
segs = [
    N("sp_u", "Pagkatapos ng j, q, x, at y, ang ü ay isinusulat na u, pero ü pa rin ang bigkas. Nakanguso ang labi."),
    P(M("去", "qù", "qu4", "sp_qu")), P(M("魚", "yú", "yu2", "sp_yu2")), P(M("雨", "yǔ", "yu3", "sp_yu3")),
    N("sp_nl", "Pagkatapos naman ng n at l, isinusulat talaga ang ü, para hindi malito sa nu at lu."),
    P(M("女", "nǚ", "nv3", "sp_nv")), P(M("綠", "lǜ", "lv4", "sp_lv")),
    N("sp_apos", "Kapag ang pantig ay nagsisimula sa a, o, o e, at may pantig sa unahan nito, "
                 "naglalagay tayo ng kudlit para malinaw ang hati ng pantig."),
    P(M("晚安", "wǎn'ān", "wan3 an1", "sp_wanan")),
    N("sp_curl", "Sa zh, ch, sh at r, ibaluktot nang bahagya ang dila pataas. Sa z, c at s, huwag itong ibaluktot. "
                 "Ihambing ang dalawang salitang ito."),
    P(M("吃", "chī", "chi1", "sp_chi")), P(M("再", "zài", "zai4", "sp_zai")),
]
SLIDES.append({"elements": els, "segments": segs})

# ---------------------------------------------------------------- 7 Basic words
basic = [("w_ni", "你", "nǐ", "ikaw", "ni3"), ("w_hao", "好", "hǎo", "mabuti", "hao3"),
         ("w_wo", "我", "wǒ", "ako", "wo3"), ("w_ta_m", "他", "tā", "siya (lalaki)", "ta1"),
         ("w_ta_f", "她", "tā", "siya (babae)", "ta1"), ("w_shi", "是", "shì", "ay; oo", "shi4"),
         ("w_bu", "不", "bù", "hindi", "bu4"), ("w_he", "喝", "hē", "uminom", "he1")]
els = header("Mahahalagang Salita", "基本詞彙")
for i, (eid, zh, py, tl, _) in enumerate(basic):
    els.append(word_card(eid, 48 + (i % 4) * 298, 165 + (i // 4) * 250, 280, 230, zh, py, tl))
segs = [N("title", "Narito ang walong batayang salita. Pakinggan ang bawat isa at ulitin.")]
for eid, zh, py, _, tts in basic:
    if eid == "w_ta_m":
        segs.append(N("w_ta_m", "Pansinin: magkapareho ang bigkas ng siya na lalaki at siya na babae. Sa pagsulat lang sila magkaiba."))
    segs.append(P(M(zh, py, tts, eid)))
SLIDES.append({"elements": els, "segments": segs})

# ---------------------------------------------------------------- 8 Classroom words
cls = [("c_qing", "請", "qǐng", "pakiusap", "qing3"), ("c_qingwen", "請問", "qǐngwèn", "puwedeng magtanong", "qing3 wen4"),
       ("c_ting", "聽", "tīng", "makinig", "ting1"), ("c_shuo", "說", "shuō", "magsalita; sabihin", "shuo1"),
       ("c_dong", "懂", "dǒng", "maintindihan", "dong3"), ("c_man", "慢", "màn", "mabagal", "man4"),
       ("c_laoshi", "老師", "lǎoshī", "guro", "lao3 shi1"), ("c_tongxue", "同學", "tóngxué", "kaklase", "tong2 xue2")]
els = header("Mga Salita sa Klase", "課堂用語")
for i, (eid, zh, py, tl, _) in enumerate(cls):
    els.append(word_card(eid, 48 + (i % 4) * 298, 165 + (i // 4) * 250, 280, 230, zh, py, tl))
segs = [N("title", "Ito naman ang mga salitang madalas mong maririnig at gagamitin sa klase. Makinig at ulitin.")]
segs += [P(M(zh, py, tts, eid)) for eid, zh, py, _, tts in cls]
SLIDES.append({"elements": els, "segments": segs})

# ---------------------------------------------------------------- 9 Example sentences
examples = [
    ("ex1", "你好。", "Nǐ hǎo.", "Kumusta.", "ni2 hao3",
     "Kumusta. Tandaan, ang unang pantig ay binibigkas na ikalawang tono."),
    ("ex2", "我很好。", "Wǒ hěn hǎo.", "Mabuti ako.", "wo3 hen2 hao3",
     "Mabuti ako. Ang hen ay ikalawang tono dahil sa hao; ang wo ay mababang ikatlong tono pa rin."),
    ("ex3", "不是。", "Bú shì.", "Hindi po.", "bu2 shi4",
     "Hindi po. Ang bu ay nagiging ikalawang tono bago ang ikaapat na tono."),
    ("ex4", "請再說一次。", "Qǐng zài shuō yí cì.", "Pakiulit po.", "qing3 zai4 shuo1 yi2 ci4",
     "Pakiulit po. Gamitin ito kapag hindi mo narinig nang malinaw."),
    ("ex5", "請說慢一點。", "Qǐng shuō màn yìdiǎn.", "Pakibagalan po ang pagsasalita.", "qing3 shuo1 man4 yi4 dian3",
     "Pakibagalan po ang pagsasalita. Gamitin ito kapag masyadong mabilis ang guro."),
]
els = header("Mga Pangungusap sa Klase", "例句")
for i, (eid, zh, py, tl, _, _) in enumerate(examples):
    y = 160 + i * 102
    els.append(E(eid, 48, y, 1184, 90,
                 [L(zh, 28, WHITE, True), L(f"{py}   —   {tl}", 20, PINYIN)],
                 fill=CARD if i % 2 == 0 else CARD_ALT, pad=24))
segs = [N("title", "Ngayon, pagsamahin natin ang mga salita sa maiikling pangungusap.")]
for eid, zh, py, _, tts, narr in examples:
    segs += [N(eid, narr), P(M(zh, py, tts, eid))]
SLIDES.append({"elements": els, "segments": segs})

# ---------------------------------------------------------------- 10/11 Dialogue
dialogue = [
    ("A", "老師好！", "Lǎoshī hǎo!", "Magandang araw po, titser!", "lao3 shi1 hao3"),
    ("B", "同學好！請聽。", "Tóngxué hǎo! Qǐng tīng.", "Magandang araw, mga estudyante! Makinig kayo.",
     "tong2 xue2 hao3 | qing3 ting1"),
    ("A", "老師，對不起，我聽不懂。", "Lǎoshī, duìbuqǐ, wǒ tīng bù dǒng.", "Titser, pasensya na po, hindi ko po naintindihan.",
     "lao3 shi1 | dui4 bu qi3 | wo3 ting1 bu4 dong3"),
    ("B", "沒問題。我說慢一點。", "Méi wèntí. Wǒ shuō màn yìdiǎn.", "Walang problema. Babagalan ko ang pagsasalita.",
     "mei2 wen4 ti2 | wo3 shuo1 man4 yi4 dian3"),
    ("A", "請再說一次。", "Qǐng zài shuō yí cì.", "Pakiulit po.", "qing3 zai4 shuo1 yi2 ci4"),
    ("B", "媽、麻、馬、罵。", "Mā, má, mǎ, mà.", "Ang apat na tono.", "ma1 | ma2 | ma3 | ma4"),
    ("A", "媽、麻、馬、罵。", "Mā, má, mǎ, mà.", "(inuulit)", "ma1 | ma2 | ma3 | ma4"),
    ("B", "很好！", "Hěn hǎo!", "Napakahusay!", "hen2 hao3"),
    ("A", "謝謝老師！", "Xièxie lǎoshī!", "Salamat po, titser!", "xie4 xie lao3 shi1"),
    ("B", "不客氣。", "Bú kèqì.", "Walang anuman.", "bu2 ke4 qi4"),
]
for part in range(2):
    els = header(f"Usapan sa Klase ({part + 1}/2)", "課堂對話")
    els.append(E("roles", 900, 60, 332, 60, [L("A = Estudyante   B = Guro", 18, DARK, True, "center")],
                 fill=ACCENT, pad=6))
    segs = []
    if part == 0:
        segs.append(N("roles", "Ngayon, pakinggan ang isang usapan sa klase. Si A ang estudyante at si B ang guro. "
                               "Bawat linya ay maririnig nang dalawang beses. Ulitin pagkatapos."))
    else:
        segs.append(N("title", "Ituloy natin ang usapan. Nagsasanay ang guro at estudyante sa apat na tono."))
    for j, (who, zh, py, tl, tts) in enumerate(dialogue[part * 5:(part + 1) * 5]):
        eid = f"d{part * 5 + j + 1}"
        y = 150 + j * 104
        els.append(E(eid, 48, y, 1184, 94,
                     [L(f"{who}：{zh}", 27, WHITE, True), L(f"{py}   —   {tl}", 19, PINYIN)],
                     fill=CARD if j % 2 == 0 else CARD_ALT, pad=24))
        segs.append(P(M(zh, py, tts, eid)))
    SLIDES.append({"elements": els, "segments": segs})

# ---------------------------------------------------------------- 12 Culture + summary
els = header("Kultura sa Taiwan at Buod", "台灣文化提醒與總結")
els += [
    E("culture", 48, 160, 1184, 150,
      [L("Kultura: Sa Taiwan, batiin ang guro bago magsimula ang klase.", 25, ACCENT, True),
       L("Kapag hindi naintindihan, magalang na sabihing 請再說一次 — hindi kailangang mahiya.", 22, WHITE)],
      fill=CARD, pad=24),
    E("cu_laoshihao", 48, 330, 580, 120, [L("老師好！", 40, WHITE, True, "center"),
                                          L("Lǎoshī hǎo! · Magandang araw po, titser!", 19, PINYIN, False, "center")], fill=CARD_ALT),
    E("cu_zaishuo", 652, 330, 580, 120, [L("請再說一次。", 40, WHITE, True, "center"),
                                         L("Qǐng zài shuō yí cì. · Pakiulit po.", 19, PINYIN, False, "center")], fill=CARD_ALT),
    E("summary", 48, 470, 1184, 180,
      [L("Buod", 25, ACCENT, True),
       L("• Apat na tono + neutral na tono     • Pagbabago ng tono: 你好, 不, 一", 22, WHITE),
       L("• Baybay ng pinyin: ü, kudlit, zh ch sh r     • Mga salita at pangungusap sa klase", 22, WHITE),
       L("Susunod: Yunit 2 · Pagbati, Paggalang at Pagpapakilala", 21, PINYIN)],
      fill=CARD, valign="top", pad=22),
]
segs = [
    N("culture", "Isang paalala tungkol sa kultura. Sa Taiwan, binabati natin ang guro bago magsimula ang klase. "
                 "At kapag hindi mo naintindihan, magalang na hilinging ulitin ito. Hindi kailangang mahiya."),
    P(M("老師好！", "Lǎoshī hǎo!", "lao3 shi1 hao3", "cu_laoshihao")),
    P(M("請再說一次。", "Qǐng zài shuō yí cì.", "qing3 zai4 shuo1 yi2 ci4", "cu_zaishuo")),
    N("summary", "Binabati kita sa pagtatapos ng unang yunit! Balikan ang mga tono, ang pagbabago ng tono, "
                 "ang baybay ng pinyin, at ang mga salita sa klase. Sa susunod na yunit, pag-aaralan natin "
                 "ang pagbati, paggalang, at pagpapakilala."),
]
SLIDES.append({"elements": els, "segments": segs})

TOTAL = len(SLIDES)
for _n, _slide in enumerate(SLIDES, start=1):
    _slide["number"] = _n
    if _n > 1:
        _slide["elements"] += footer(_n, TOTAL)
