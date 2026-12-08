"""Mandarin A1 Course (Kolecion) – Unit 2 (問候、禮貌與自我介紹 / Pagbati, Paggalang at Pagpapakilala).

Same structure as content.py (unit 1). Content follows scripts/mandarin-a1/units-01-05.mjs (position 2).
MOSS-TTS input is tone-numbered Pinyin in pypinyin TONE3 form (neutral tone has no number, ü = v),
using the spoken tones after tone sandhi (e.g. 小姐 xiao2 jie3, 不客氣 bu2 ke4 qi4).
"""
from content import (ACCENT, CARD, CARD_ALT, DARK, MUTED, PINYIN, WHITE, E, L, M, N, P,
                     footer, header, word_card)

UNIT_TITLE_TL = "Yunit 2: Pagbati, Paggalang at Pagpapakilala"
UNIT_TITLE_ZH = "第二單元：問候、禮貌與自我介紹"


def grid(words, per_row, top=165, height=225, gap=18, left=48, width=1184):
    """word cards: (id, zh, pinyin, filipino, tts)"""
    rows = (len(words) + per_row - 1) // per_row
    w = (width - gap * (per_row - 1)) // per_row
    h = height if rows <= 2 else 150
    els = []
    for i, (eid, zh, py, tl, _) in enumerate(words):
        r, c = divmod(i, per_row)
        els.append(word_card(eid, left + c * (w + gap), top + r * (h + gap), w, h, zh, py, tl))
    return els


def practice(words):
    return [P(M(zh, py, tts, eid)) for eid, zh, py, _, tts in words]


SLIDES = []

# ---------------------------------------------------------------- 1 Cover
SLIDES.append({
    "elements": [
        E("hdr_brand", 40, 22, 900, 28,
          [L("KOLECION Training Center  ·  Mandarin A1 Course (Kolecion)", 17, ACCENT, True)], fill=None, pad=0),
        E("badge", 490, 150, 300, 44, [L("TOCFL A1 · CEFR A1 · 10 oras", 19, DARK, True, "center")],
          fill=ACCENT, pad=6),
        E("cover_title", 100, 220, 1080, 170,
          [L(UNIT_TITLE_TL, 46, WHITE, True, "center"), L(UNIT_TITLE_ZH, 32, PINYIN, False, "center")], fill=CARD),
        E("cover_sub", 100, 420, 1080, 130,
          [L("Bumati, magpasalamat at humingi ng paumanhin", 25, WHITE, False, "center"),
           L("Ipakilala ang sarili · Tawagin nang tama ang pamilya ng amo", 25, WHITE, False, "center")],
          fill=CARD_ALT),
    ],
    "segments": [
        N("cover_title", "Maligayang pagbabalik sa Mandarin A1 Course ng Kolecion Training Center. "
                         "Ito ang ikalawang yunit: Pagbati, Paggalang at Pagpapakilala."),
        N("cover_sub", "Sa yunit na ito, matututo kang bumati, magpasalamat at humingi ng paumanhin, "
                       "magpakilala, at tawagin nang tama ang pamilya ng iyong amo."),
    ],
})

# ---------------------------------------------------------------- 2 Goals
goals = [
    ("goal1", "1. Bumati, magpasalamat at humingi ng paumanhin"),
    ("goal2", "2. Sabihin ang pangalan, nasyonalidad at trabaho"),
    ("goal3", "3. Tawagin nang tama ang amo at ang kanyang pamilya"),
    ("goal4", "4. Gamitin ang 我是…, 我叫…, 你叫什麼名字？ at …呢？"),
]
SLIDES.append({
    "elements": header("Mga Layunin ng Aralin", "學習目標")
    + [E(eid, 90, 170 + i * 118, 1100, 98, [L(t, 28, WHITE, True)], fill=CARD if i % 2 == 0 else CARD_ALT, pad=28)
       for i, (eid, t) in enumerate(goals)],
    "segments": [
        N("title", "Ito ang apat na layunin ng ating aralin."),
        N("goal1", "Una, matututo kang bumati, magpasalamat, at humingi ng paumanhin."),
        N("goal2", "Ikalawa, masasabi mo ang iyong pangalan, nasyonalidad, at trabaho."),
        N("goal3", "Ikatlo, matatawag mo nang tama ang iyong amo at ang kanyang pamilya."),
        N("goal4", "At ikaapat, magagamit mo ang mga simpleng pattern ng pangungusap para magpakilala at magtanong."),
    ],
})

# ---------------------------------------------------------------- 3 Greetings
greet = [("g_nihao", "你好", "nǐ hǎo", "kumusta", "ni2 hao3"),
         ("g_ninhao", "您好", "nín hǎo", "magandang araw po", "nin2 hao3"),
         ("g_zaoan", "早安", "zǎo'ān", "magandang umaga", "zao3 an1"),
         ("g_wuan", "午安", "wǔ'ān", "magandang hapon", "wu3 an1"),
         ("g_wanan", "晚安", "wǎn'ān", "magandang gabi", "wan3 an1"),
         ("g_huanying", "歡迎", "huānyíng", "maligayang pagdating", "huan1 ying2"),
         ("g_zaijian", "再見", "zàijiàn", "paalam", "zai4 jian4"),
         ("g_mingtian", "明天見", "míngtiān jiàn", "kita tayo bukas", "ming2 tian1 jian4")]
SLIDES.append({
    "elements": header("Pagbati", "問候") + grid(greet, 4),
    "segments": [N("title", "Magsimula tayo sa mga pagbati. Pakinggan ang bawat isa at ulitin.")]
    + practice(greet[:1])
    + [N("g_ninhao", "Mas magalang ang nin hao. Gamitin ito sa amo, sa matatanda, at sa mga taong hindi mo pa kilala.")]
    + practice(greet[1:2])
    + [N("g_zaoan", "Sa umaga, hapon, at gabi, may kanya-kanyang pagbati. Sa pinyin, may kudlit bago ang an.")]
    + practice(greet[2:]),
})

# ---------------------------------------------------------------- 4 Thanks & apologies
polite = [("p_xiexie", "謝謝", "xièxie", "salamat", "xie4 xie"),
          ("p_bukeqi", "不客氣", "bú kèqì", "walang anuman", "bu2 ke4 qi4"),
          ("p_duibuqi", "對不起", "duìbuqǐ", "pasensya na; patawad", "dui4 bu qi3"),
          ("p_meiguanxi", "沒關係", "méi guānxi", "okay lang", "mei2 guan1 xi"),
          ("p_buhaoyisi", "不好意思", "bù hǎoyìsi", "pasensya na po sa abala", "bu4 hao3 yi4 si")]
els = header("Pasasalamat at Paghingi ng Paumanhin", "道謝與道歉")
for i, (eid, zh, py, tl, _) in enumerate(polite):
    els.append(word_card(eid, 48 + i * 240, 165, 222, 270, zh, py, tl))
els.append(E("bu_tip", 48, 460, 1184, 190,
             [L("Bigkas ng 不", 26, ACCENT, True),
              L("不 + ika-4 na tono → bú:   不客氣 bú kèqì", 24, WHITE),
              L("不 + ika-3 na tono → bù:   不好意思 bù hǎoyìsi", 24, WHITE)],
             fill=CARD_ALT, valign="top", pad=22))
SLIDES.append({
    "elements": els,
    "segments": [N("title", "Ngayon, ang pagpapasalamat at paghingi ng paumanhin.")]
    + practice(polite[:2])
    + [N("p_duibuqi", "Kapag nagkamali ka, sabihin ang dui bu qi. Ang sagot naman ay mei guan xi, ibig sabihin, okay lang.")]
    + practice(polite[2:4])
    + [N("p_buhaoyisi", "Bago ka humingi ng tulong o magtanong, sabihin muna ang bu hao yi si. Napakagalang nito sa Taiwan.")]
    + practice(polite[4:])
    + [N("bu_tip", "Tandaan ang bigkas ng bu. Bago ang ikaapat na tono, nagiging ikalawang tono ito. "
                   "Bago ang ikatlong tono, nananatili itong ikaapat na tono.")],
})

# ---------------------------------------------------------------- 5 Names & question words
names = [("n_mingzi", "名字", "míngzi", "pangalan", "ming2 zi"),
         ("n_xing", "姓", "xìng", "apelyido", "xing4"),
         ("n_guixing", "貴姓", "guìxìng", "apelyido po", "gui4 xing4"),
         ("n_jiao", "叫", "jiào", "ang pangalan ay", "jiao4"),
         ("n_shenme", "什麼", "shénme", "ano", "shen2 me"),
         ("n_shei", "誰", "shéi", "sino", "shei2"),
         ("n_na", "哪", "nǎ", "alin", "na3")]
SLIDES.append({
    "elements": header("Pangalan at mga Salitang Pananong", "名字與疑問詞") + grid(names, 4),
    "segments": [N("title", "Para magpakilala, kailangan natin ang mga salitang ito tungkol sa pangalan.")]
    + practice(names[:2])
    + [N("n_guixing", "Ang gui xing ay magalang na paraan ng pagtatanong ng apelyido. Gamitin ito sa amo.")]
    + practice(names[2:5])
    + [N("n_shei", "Sa Taiwan, ang salitang sino ay karaniwang binibigkas na shei, sa ikalawang tono.")]
    + practice(names[5:]),
})

# ---------------------------------------------------------------- 6 Countries & people
countries = [("c_guojia", "國家", "guójiā", "bansa", "guo2 jia1"),
             ("c_feilvbin", "菲律賓", "Fēilǜbīn", "Pilipinas", "fei1 lv4 bin1"),
             ("c_taiwan", "台灣", "Táiwān", "Taiwan", "tai2 wan1"),
             ("c_yinni", "印尼", "Yìnní", "Indonesia", "yin4 ni2"),
             ("c_yuenan", "越南", "Yuènán", "Vietnam", "yue4 nan2"),
             ("c_taiguo", "泰國", "Tàiguó", "Thailand", "tai4 guo2"),
             ("c_ren", "人", "rén", "tao", "ren2"),
             ("c_feilvbinren", "菲律賓人", "Fēilǜbīnrén", "Pilipino", "fei1 lv4 bin1 ren2"),
             ("c_taiwanren", "台灣人", "Táiwānrén", "Taiwanese", "tai2 wan1 ren2")]
els = header("Mga Bansa at Nasyonalidad", "國家與國籍") + grid(countries[:6], 6, height=200)
els += [word_card(eid, 48 + i * 400, 400, 384, 200, zh, py, tl)
        for i, (eid, zh, py, tl, _) in enumerate(countries[6:])]
els.append(E("ren_tip", 48, 616, 1184, 56, [L("Bansa + 人 = nasyonalidad   (菲律賓 + 人 = 菲律賓人)", 22, ACCENT, True, "center")],
             fill=CARD_ALT, pad=8))
SLIDES.append({
    "elements": els,
    "segments": [N("title", "Ito ang mga pangalan ng ilang bansa. Makinig at ulitin.")]
    + practice(countries[:6])
    + [N("ren_tip", "Madali lang sabihin ang nasyonalidad. Idagdag ang ren, na ibig sabihin ay tao, pagkatapos ng pangalan ng bansa.")]
    + practice(countries[6:]),
})

# ---------------------------------------------------------------- 7 Jobs
jobs = [("j_gongzuo", "工作", "gōngzuò", "trabaho", "gong1 zuo4"),
        ("j_yigong", "移工", "yígōng", "migranteng manggagawa", "yi2 gong1"),
        ("j_kanhu", "看護", "kānhù", "caregiver", "kan1 hu4"),
        ("j_bangyong", "幫傭", "bāngyōng", "kasambahay", "bang1 yong1"),
        ("j_zuoyeyuan", "作業員", "zuòyèyuán", "operator sa pabrika", "zuo4 ye4 yuan2"),
        ("j_nonggong", "農工", "nónggōng", "manggagawa sa bukid", "nong2 gong1"),
        ("j_pengyou", "朋友", "péngyǒu", "kaibigan", "peng2 you3")]
SLIDES.append({
    "elements": header("Trabaho", "工作") + grid(jobs, 4),
    "segments": [N("title", "Ngayon, mga salita tungkol sa trabaho. Hanapin ang iyong sariling trabaho at ulitin ito nang malakas.")]
    + practice(jobs),
})

# ---------------------------------------------------------------- 8 Addressing the employer's family
family = [("f_xiansheng", "先生", "xiānshēng", "Sir; Ginoo", "xian1 sheng1"),
          ("f_xiaojie", "小姐", "xiǎojiě", "Miss; Binibini", "xiao2 jie3"),
          ("f_taitai", "太太", "tàitai", "Ma'am; Ginang", "tai4 tai"),
          ("f_agong", "阿公", "āgōng", "lolo", "a1 gong1"),
          ("f_ama", "阿嬤", "ámà", "lola", "a2 ma4"),
          ("f_laoban", "老闆", "lǎobǎn", "amo; boss", "lao2 ban3"),
          ("f_guzhu", "雇主", "gùzhǔ", "employer", "gu4 zhu3")]
SLIDES.append({
    "elements": header("Pagtawag sa Amo at sa Pamilya Nito", "稱呼雇主與家人") + grid(family, 4),
    "segments": [N("title", "Mahalagang tawagin nang tama ang amo at ang kanyang pamilya. Makinig at ulitin.")]
    + practice(family[:3])
    + [N("f_agong", "Ang mga matatandang lolo at lola ay tinatawag na a gong at a ma.")]
    + practice(family[3:5])
    + [N("f_laoban", "Ang amo sa trabaho ay maaaring tawaging lao ban. Ang gu zhu naman ay ang salita para sa employer.")]
    + practice(family[5:]),
})

# ---------------------------------------------------------------- 8b Grandparents (father's / mother's side)
grand = [("f_yeye", "爺爺", "yéye", "lolo (ama ng tatay)", "ye2 ye"),
         ("f_nainai", "奶奶", "nǎinai", "lola (ina ng tatay)", "nai3 nai"),
         ("f_waigong", "外公", "wàigōng", "lolo (ama ng nanay)", "wai4 gong1"),
         ("f_waipo", "外婆", "wàipó", "lola (ina ng nanay)", "wai4 po2")]
SLIDES.append({
    "elements": header("Lolo at Lola sa Panig ng Tatay at Nanay", "爺爺、奶奶、外公、外婆") + grid(grand, 4),
    "segments": [N("title", "May iba pang tawag sa lolo at lola. Ang ye ye at nai nai ay ang mga magulang ng tatay.")]
    + practice(grand[:2])
    + [N("f_waigong", "Ang wai gong at wai po naman ay ang mga magulang ng nanay.")]
    + practice(grand[2:]),
})

# ---------------------------------------------------------------- 9 Useful words
useful = [("u_hen", "很", "hěn", "napaka-", "hen3"),
          ("u_gaoxing", "高興", "gāoxìng", "masaya", "gao1 xing4"),
          ("u_renshi", "認識", "rènshi", "makilala", "ren4 shi"),
          ("u_ye", "也", "yě", "din; rin", "ye3"),
          ("u_ne", "呢", "ne", "ikaw naman?", "ne"),
          ("u_sui", "歲", "suì", "taong gulang", "sui4"),
          ("u_women", "我們", "wǒmen", "tayo; kami", "wo3 men"),
          ("u_nimen", "你們", "nǐmen", "kayo", "ni3 men"),
          ("u_tamen", "他們", "tāmen", "sila", "ta1 men"),
          ("u_nianqing", "年輕", "niánqīng", "bata pa", "nian2 qing1")]
SLIDES.append({
    "elements": header("Iba Pang Mahahalagang Salita", "其他常用詞") + grid(useful, 5, height=230),
    "segments": [N("title", "Narito ang iba pang salitang madalas gamitin sa pagpapakilala. Makinig at ulitin.")]
    + practice(useful[:4])
    + [N("u_ne", "Ang ne ay inilalagay sa dulo para ibalik ang tanong, parang ikaw naman. Neutral na tono ito.")]
    + practice(useful[4:]),
})

# ---------------------------------------------------------------- 10 Sentence patterns
patterns = [("pt_woshi", "我是 + nasyonalidad / trabaho", "Pilipino ako. / Caregiver ako."),
            ("pt_wojiao", "我叫 + pangalan", "Ang pangalan ko ay …"),
            ("pt_shenme", "你叫什麼名字？", "Ano ang pangalan mo?"),
            ("pt_ne", "… 呢？", "Ikaw naman? (ibalik ang tanong)")]
SLIDES.append({
    "elements": header("Mga Pattern ng Pangungusap", "句型")
    + [E(eid, 90, 165 + i * 122, 1100, 104, [L(a, 30, WHITE, True), L(b, 21, PINYIN)],
         fill=CARD if i % 2 == 0 else CARD_ALT, pad=28) for i, (eid, a, b) in enumerate(patterns)],
    "segments": [
        N("title", "Ngayon, apat na pattern ng pangungusap para sa pagpapakilala."),
        N("pt_woshi", "Una: wo shi, at pagkatapos ay ang iyong nasyonalidad o trabaho. Halimbawa, Pilipino ako, o caregiver ako."),
        N("pt_wojiao", "Ikalawa: wo jiao, at pagkatapos ay ang iyong pangalan."),
        N("pt_shenme", "Ikatlo: ang tanong na ano ang pangalan mo."),
        N("pt_ne", "At ikaapat: idagdag ang ne sa dulo para ibalik ang tanong sa kausap mo."),
    ],
})

# ---------------------------------------------------------------- 11 Example sentences
examples = [("ex1", "我是菲律賓人。", "Wǒ shì Fēilǜbīnrén.", "Pilipino ako.", "wo3 shi4 fei1 lv4 bin1 ren2"),
            ("ex2", "我叫安娜。", "Wǒ jiào Ānnà.", "Ang pangalan ko ay Anna.", "wo3 jiao4 an1 na4"),
            ("ex3", "我不是台灣人。", "Wǒ bú shì Táiwānrén.", "Hindi ako Taiwanese.", "wo3 bu2 shi4 tai2 wan1 ren2"),
            ("ex4", "你叫什麼名字？", "Nǐ jiào shénme míngzi?", "Ano ang pangalan mo?", "ni3 jiao4 shen2 me ming2 zi"),
            ("ex5", "我是看護，她是幫傭。", "Wǒ shì kānhù, tā shì bāngyōng.", "Caregiver ako, kasambahay naman siya.",
             "wo3 shi4 kan1 hu4 | ta1 shi4 bang1 yong1"),
            ("ex6", "阿嬤也可以叫奶奶。", "Ámà yě kěyǐ jiào nǎinai.", "Puwede ring tawaging nǎinai si Lola.",
             "a2 ma4 ye2 ke2 yi3 jiao4 nai3 nai")]
narr = {
    "ex1": "Pilipino ako.",
    "ex2": "Ang pangalan ko ay Anna. Palitan ang Anna ng sarili mong pangalan.",
    "ex3": "Hindi ako Taiwanese. Ang bu ay nagiging ikalawang tono bago ang shi.",
    "ex4": "Ano ang pangalan mo?",
    "ex5": "Caregiver ako, kasambahay naman siya.",
    "ex6": "Puwede ring tawaging nai nai si Lola.",
}
for part, (lo, hi) in enumerate(((0, 3), (3, 6))):
    els = header(f"Mga Halimbawang Pangungusap ({part + 1}/2)", "例句")
    segs = [N("title", "Pakinggan ang mga halimbawang pangungusap. Ulitin ang bawat isa pagkatapos ng dalawang beses."
              if part == 0 else "Ituloy natin ang mga halimbawang pangungusap. Makinig at ulitin.")]
    for j, (eid, zh, py, tl, tts) in enumerate(examples[lo:hi]):
        els.append(E(eid, 48, 160 + j * 102, 1184, 90, [L(zh, 28, WHITE, True), L(f"{py}   —   {tl}", 20, PINYIN)],
                     fill=CARD if j % 2 == 0 else CARD_ALT, pad=24))
        segs += [N(eid, narr[eid]), P(M(zh, py, tts, eid))]
    SLIDES.append({"elements": els, "segments": segs})

# ---------------------------------------------------------------- 12/13 Dialogue
dialogue = [
    ("A", "您好！我叫安娜，我是菲律賓人。", "Nín hǎo! Wǒ jiào Ānnà, wǒ shì Fēilǜbīnrén.", "Magandang araw po! Ako po si Anna, Pilipino po ako.",
     "nin2 hao3 | wo3 jiao4 an1 na4 | wo3 shi4 fei1 lv4 bin1 ren2"),
    ("B", "你好！歡迎你來台灣。", "Nǐ hǎo! Huānyíng nǐ lái Táiwān.", "Kumusta! Maligayang pagdating sa Taiwan.",
     "ni2 hao3 | huan1 ying2 ni3 lai2 tai2 wan1"),
    ("A", "謝謝！請問您貴姓？", "Xièxie! Qǐngwèn nín guìxìng?", "Salamat po! Ano po ang apelyido ninyo?",
     "xie4 xie | qing3 wen4 nin2 gui4 xing4"),
    ("B", "我姓陳。你叫我陳太太。", "Wǒ xìng Chén. Nǐ jiào wǒ Chén tàitai.", "Chen ang apelyido ko. Tawagin mo akong Mrs. Chen.",
     "wo3 xing4 chen2 | ni3 jiao4 wo3 chen2 tai4 tai"),
    ("A", "陳太太好！很高興認識您。", "Chén tàitai hǎo! Hěn gāoxìng rènshi nín.", "Magandang araw po, Mrs. Chen! Ikinagagalak ko po kayong makilala.",
     "chen2 tai4 tai hao3 | hen3 gao1 xing4 ren4 shi nin2"),
    ("B", "我也很高興認識你。這是阿嬤。", "Wǒ yě hěn gāoxìng rènshi nǐ. Zhè shì ámà.", "Ikinagagalak din kitang makilala. Ito si Lola.",
     "wo2 ye2 hen3 gao1 xing4 ren4 shi ni3 | zhe4 shi4 a2 ma4"),
    ("A", "阿嬤好！我是您的看護。", "Ámà hǎo! Wǒ shì nín de kānhù.", "Magandang araw po, Lola! Ako po ang inyong caregiver.",
     "a2 ma4 hao3 | wo3 shi4 nin2 de kan1 hu4"),
    ("B", "好，好。你幾歲？", "Hǎo, hǎo. Nǐ jǐ suì?", "Sige, sige. Ilang taon ka na?", "hao3 | hao3 | ni2 ji3 sui4"),
    ("A", "我三十歲。", "Wǒ sānshí suì.", "Tatlumpung taong gulang po ako.", "wo3 san1 shi2 sui4"),
]
for part, (lo, hi) in enumerate(((0, 5), (5, 9))):
    els = header(f"Usapan: Unang Araw sa Bahay ng Amo ({part + 1}/2)", "對話")
    els.append(E("roles", 900, 60, 332, 60, [L("A = Anna   B = Mrs. Chen", 18, DARK, True, "center")],
                 fill=ACCENT, pad=6))
    if part == 0:
        segs = [N("roles", "Pakinggan ang usapan. Unang araw ni Anna sa bahay ng kanyang amo na si Mrs. Chen. "
                           "Bawat linya ay maririnig nang dalawang beses. Ulitin pagkatapos.")]
    else:
        segs = [N("title", "Ituloy natin. Ipinakilala ni Mrs. Chen si Lola, ang aalagaan ni Anna.")]
    for j, (who, zh, py, tl, tts) in enumerate(dialogue[lo:hi]):
        eid = f"d{lo + j + 1}"
        els.append(E(eid, 48, 150 + j * 104, 1184, 94, [L(f"{who}：{zh}", 27, WHITE, True), L(f"{py}   —   {tl}", 17, PINYIN)],
                     fill=CARD if j % 2 == 0 else CARD_ALT, pad=24))
        segs.append(P(M(zh, py, tts, eid)))
    SLIDES.append({"elements": els, "segments": segs})

# ---------------------------------------------------------------- 14 Culture + summary
els = header("Kultura sa Taiwan at Buod", "台灣文化提醒與總結")
els += [
    E("culture1", 48, 160, 580, 220, [L("Pagbati", 25, ACCENT, True),
                                      L("Sa Taiwan, madalas tumango at ngumiti sa halip na makipagkamay.", 21, WHITE),
                                      L("Bago humingi ng tulong: 不好意思", 21, WHITE)], fill=CARD, valign="top", pad=22),
    E("culture2", 652, 160, 580, 220, [L("Pagtawag", 25, ACCENT, True),
                                       L("Matatanda: 阿公 · 阿嬤", 21, WHITE),
                                       L("Amo: 先生 · 太太 · 老闆", 21, WHITE)], fill=CARD, valign="top", pad=22),
    E("summary", 48, 400, 1184, 250,
      [L("Buod", 25, ACCENT, True),
       L("• Pagbati: 你好 · 您好 · 早安 · 晚安 · 再見", 22, WHITE),
       L("• Paggalang: 謝謝 · 不客氣 · 對不起 · 沒關係 · 不好意思", 22, WHITE),
       L("• Pagpapakilala: 我叫… · 我是菲律賓人 · 我是看護", 22, WHITE),
       L("Susunod: Yunit 3 · Mga Numero, Oras at Petsa", 21, PINYIN)],
      fill=CARD_ALT, valign="top", pad=22),
]
SLIDES.append({
    "elements": els,
    "segments": [
        N("culture1", "Paalala tungkol sa kultura. Sa Taiwan, madalas tumango at ngumiti ang mga tao sa halip na makipagkamay. "
                      "At bago humingi ng tulong o magtanong, sabihin muna ang bu hao yi si."),
        N("culture2", "Tawagin ang matatanda na a gong at a ma, at ang amo na xian sheng, tai tai, o lao ban."),
        N("summary", "Binabati kita sa pagtatapos ng ikalawang yunit! Ngayon, kaya mo nang bumati, magpasalamat, "
                     "humingi ng paumanhin, at ipakilala ang iyong sarili. Sa susunod na yunit, pag-aaralan natin "
                     "ang mga numero, oras, at petsa."),
    ],
})

TOTAL = len(SLIDES)
for _n, _slide in enumerate(SLIDES, start=1):
    _slide["number"] = _n
    if _n > 1:
        _slide["elements"] += footer(_n, TOTAL, UNIT_TITLE_TL)
