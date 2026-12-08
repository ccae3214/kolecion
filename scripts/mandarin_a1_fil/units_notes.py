"""Hand-written Filipino teaching notes per unit (units 3-23), from each unit's topics_tl.
Units 20-22 are the extra units (employer interview, kitchen, first day); the review is unit 23.

On-slide text (cover, goals, points[].lines, culture.lines) may contain Chinese and tone-marked Pinyin.
Narration (cover_narr, points[].narr, scene, culture.narr, goal narration) is plain Filipino; numbers are
written out so the narrator reads them as intended. A goal may be (on-slide text, narration).
"""

NOTES = {
    3: {
        "cover": ["Mga numero at numero ng telepono", "Oras, araw at petsa · Pagkasundo sa oras"],
        "cover_narr": "Sa yunit na ito, matututo kang magbilang, magsabi ng numero ng telepono, magtanong ng oras, "
                      "araw, at petsa, at makipagkasundo sa oras.",
        "goals": ["Masabi ang mga numero hanggang sampung libo", "Masabi ang numero ng telepono",
                  "Magtanong at sumagot tungkol sa oras, araw at petsa", "Makipagkasundo sa oras ng pagkikita"],
        "points": [
            {"title": "Pattern", "lines": ["現在幾點？  ·  今天星期幾？", "……是多少？  ·  幾月幾號？"],
             "narr": "Ito ang mga pattern: anong oras na, anong araw ngayon, ano ang numero o halaga, at anong buwan at petsa."},
            {"title": "一: yī / yí / yì", "lines": ["Nagbibilang o numero: yī  (一一九 yī yī jiǔ)",
                                                    "Bago ang measure word: 一個 yí ge · 一天 yì tiān"],
             "narr": "Kapag nagbibilang o nagbabasa ng numero, unang tono ang yi. Pero bago ang measure word, nagbabago ang tono nito."},
            {"title": "兩 at 二", "lines": ["兩 bago ang measure word: 兩個人", "二 sa pagbibilang at numero"],
             "narr": "Gamitin ang liang bago ang measure word, at ang er kapag nagbibilang o nagbabasa ng numero."},
            {"title": "Bigkas sa Taiwan", "lines": ["星期 xīngqí  ·  禮拜 lǐbài  ·  多少 duōshǎo"],
             "narr": "Sa Taiwan, ikalawang tono ang huling pantig ng xing qi, at madalas ding sabihin ang li bai."},
        ],
        "roles": "A = Anna   B = Amo",
        "scene": "Pakinggan ang usapan ni Anna at ng kanyang amo tungkol sa oras, araw, at numero ng telepono. "
                 "Bawat linya ay maririnig nang dalawang beses. Ulitin pagkatapos.",
        "culture": {"lines": ["Ang mobile number sa Taiwan ay 10 digit at nagsisimula sa 09.",
                              "Maging nasa oras. Tumawag muna kung mahuhuli."],
                    "narr": "Paalala tungkol sa kultura. Ang mobile number sa Taiwan ay sampung digit at nagsisimula sa zero nine. "
                            "Mahalaga ang pagiging nasa oras, kaya tumawag muna kung mahuhuli ka."},
    },
    4: {
        "cover": ["Hanapin ang ahente sa paliparan", "Mga dokumento · Humingi ng tulong kapag may nawala"],
        "cover_narr": "Sa yunit na ito, matututo kang hanapin ang iyong ahente sa paliparan, magsalita tungkol sa iyong "
                      "mga dokumento, at humingi ng tulong kapag may nawala.",
        "goals": ["Mahanap at makausap ang ahente sa paliparan", "Masabi ang mga pangalan ng mahahalagang dokumento",
                  "Mag-report kapag nawala ang dokumento", "Maintindihan ang mga utos tulad ng pumirma dito"],
        "points": [
            {"title": "Pattern", "lines": ["這是我的 + dokumento  ·  我的……不見了", "請在這裡簽名  ·  我要找 + tao"],
             "narr": "Ito ang mga pattern: ito ang aking dokumento, nawawala ang aking gamit, pakipirma dito, at hinahanap ko ang isang tao."},
            {"title": "Bigkas", "lines": ["居留證 jūliúzhèng: ang u pagkatapos ng j ay parang ü",
                                          "不見了 bú jiàn le: bú bago ang ika-4 na tono"],
             "narr": "Sa salitang ju liu zheng, ang u pagkatapos ng j ay binibigkas na parang ü. "
                     "Sa bu jian le, ikalawang tono ang bu dahil ikaapat na tono ang kasunod."},
            {"title": "Karapatan mo", "lines": ["Ikaw ang magtatago ng pasaporte at ARC.", "Bawal itong itago ng amo o ahensya."],
             "narr": "Tandaan, ikaw ang magtatago ng iyong pasaporte at ARC. Ayon sa batas, hindi ito puwedeng itago ng amo o ng ahensya."},
        ],
        "roles": "A = G. Li (ahente)   B = Anna",
        "scene": "Pakinggan ang usapan. Sinundo ni Ginoong Li, ang ahente, si Anna sa paliparan. "
                 "Bawat linya ay maririnig nang dalawang beses. Ulitin pagkatapos.",
        "culture": {"lines": ["Bago pumirma, magtanong sa interpreter kung may hindi malinaw.",
                              "Huwag pumirma kung hindi pa rin naiintindihan.", "I-save sa telepono ang numero ng ahente."],
                    "narr": "Paalala. Bago pumirma, magtanong muna sa interpreter kung may hindi ka naiintindihan, at huwag pumirma "
                            "kung hindi pa rin malinaw. I-save din sa telepono ang numero ng iyong ahente."},
    },
    5: {
        "cover": ["Mga gamit sa kuwarto at dormitoryo · Pag-report ng sira", "Paghihiwalay ng basura · Mga patakaran sa dorm"],
        "cover_narr": "Sa yunit na ito, matututo kang magsalita tungkol sa iyong kuwarto at dormitoryo, mag-report ng sira, "
                      "maghiwalay ng basura, at sumunod sa mga patakaran ng dorm.",
        "goals": ["Masabi ang mga gamit sa kuwarto at dormitoryo", "Mag-report kapag may sira",
                  "Maghiwalay ng basura ayon sa paraan sa Taiwan", "Sundin ang mga patakaran ng dorm"],
        "points": [
            {"title": "Pattern", "lines": ["……在哪裡？  ·  ……壞了", "寶特瓶要資源回收  ·  不可以 + gawain"],
             "narr": "Ito ang mga pattern: nasaan ang isang bagay, sira na ang isang bagay, ano ang dapat gawin sa isang bagay, at kung ano ang bawal."},
            {"title": "Bigkas", "lines": ["垃圾 lèsè (Taiwan) · lājī (maririnig din)",
                                          "冷氣 lěngqì: ang q ay parang \"ch\" na nakabanat ang labi"],
             "narr": "Sa Taiwan, le se ang pamantayang bigkas ng basura, pero maririnig mo rin ang la ji, kaya alamin ang dalawa. "
                     "Ang q naman ay parang ch na nakabanat ang labi."},
        ],
        "roles": "A = Amo   B = Anna",
        "scene": "Pakinggan ang usapan. Ipinapakita ng amo kay Anna ang kanyang kuwarto at ipinapaliwanag ang tungkol sa basura. "
                 "Ulitin ang bawat linya pagkatapos ng dalawang beses.",
        "culture": {"lines": ["Walang basura sa kalsada: iabot ito sa trak ng basura sa takdang oras.",
                              "Paghiwalayin: karaniwang basura · recyclable · tirang pagkain.",
                              "Tahimik sa gabi · Bawal manigarilyo sa loob."],
                    "narr": "Paalala tungkol sa kultura. Sa Taiwan, walang basurang iniiwan sa kalsada. Iniaabot ito sa trak ng basura "
                            "sa takdang oras, kaya lumabas kapag narinig mo ang musika nito. Paghiwalayin ang karaniwang basura, "
                            "recyclable, at tirang pagkain. Tumahimik sa gabi, at bawal manigarilyo sa loob."},
    },
    6: {
        "cover": ["Umorder sa convenience store at kainan", "Sabihin ang hindi mo kinakain · Dine-in o take-out"],
        "cover_narr": "Sa yunit na ito, matututo kang umorder sa convenience store at maliliit na kainan, sabihin ang hindi mo "
                      "kinakain, at sumagot sa mga karaniwang tanong ng tindera.",
        "goals": ["Umorder ng pagkain at inumin", "Sabihin ang hindi mo kinakain", "Sabihin kung dine-in o take-out",
                  "Sumagot kung iinitin o kailangan ng supot"],
        "points": [
            {"title": "Pattern", "lines": ["我要一個便當  ·  ……還是……？", "我不吃 + pagkain  ·  請幫我 + gawain"],
             "narr": "Ito ang mga pattern: gusto ko ng isang bagay, ito ba o iyon, hindi ako kumakain ng isang pagkain, at pakitulungan mo ako."},
            {"title": "Bigkas", "lines": ["一個 yí ge  ·  一杯 yì bēi  ·  不辣 bú là", "微波 wéibō (bigkas sa Taiwan)"],
             "narr": "Pansinin ang bigkas: yi ge, yi bei, at bu la. Nagbabago ang tono ng yi at bu ayon sa kasunod na tono."},
        ],
        "roles": "A = Tindera   B = Anna",
        "scene": "Pakinggan ang usapan sa convenience store. Bumibili si Anna ng pagkain. "
                 "Bawat linya ay maririnig nang dalawang beses. Ulitin pagkatapos.",
        "culture": {"lines": ["Itatanong: 要微波嗎？ (iinitin ba?) · 要袋子嗎？ (supot?)",
                              "May bayad ang plastik na supot.", "我不吃豬肉 · 我吃素"],
                    "narr": "Paalala. Napakaraming convenience store sa Taiwan. Puwede kang bumili ng pagkain, magbayad ng bill, at "
                            "mag-top up doon. Tatanungin ka kung iinitin ang pagkain at kung kailangan mo ng supot, at may bayad "
                            "ang plastik na supot. Kung hindi ka kumakain ng baboy o vegetarian ka, sabihin lang ito."},
    },
    7: {
        "cover": ["Sumakay ng bus, MRT at tren · EasyCard", "Magtanong ng direksiyon at intindihin ang sagot"],
        "cover_narr": "Sa yunit na ito, matututo kang sumakay ng bus, MRT, at tren, gumamit ng EasyCard, at magtanong ng direksiyon.",
        "goals": ["Sumakay ng bus, MRT at tren", "Gumamit ng EasyCard", "Magtanong ng direksiyon",
                  "Maintindihan ang simpleng sagot: diretso, kaliwa, kanan"],
        "points": [
            {"title": "Pattern", "lines": ["請問，……在哪裡？  ·  ……怎麼走？", "往前直走，在……左轉／右轉  ·  坐 + sasakyan + 去 + lugar"],
             "narr": "Ito ang mga pattern: nasaan ang isang lugar, paano pumunta doon, dumiretso at kumaliwa o kumanan, "
                     "at sumakay ng sasakyan papunta sa isang lugar."},
            {"title": "Bigkas", "lines": ["遠不遠 yuǎn bù yuǎn: bù", "綠 lǜ: ngumuso  ·  捷運 jiéyùn: u = ü"],
             "narr": "Sa yuan bu yuan, ikaapat na tono ang bu. Ngumuso para sa ü, at sa jie yun, ang u pagkatapos ng j at y "
                     "ay binibigkas na parang ü."},
        ],
        "roles": "A = Anna   B = Dumaraan",
        "scene": "Pakinggan ang usapan. Nagtatanong si Anna ng direksiyon papunta sa istasyon ng tren. "
                 "Ulitin ang bawat linya pagkatapos ng dalawang beses.",
        "culture": {"lines": ["Bawal kumain at uminom sa MRT.", "Ibigay ang priority seat sa matatanda at buntis.",
                              "Tumawid sa pedestrian lane kapag berde ang ilaw."],
                    "narr": "Paalala. Bawal kumain at uminom sa MRT sa Taiwan. Ibigay ang priority seat sa matatanda, buntis, at "
                            "nangangailangan. Maraming motorsiklo, kaya tumawid sa pedestrian lane kapag berde ang ilaw."},
    },
    8: {
        "cover": ["Magtanong ng presyo at tumawad · ATM", "Magpadala ng pera sa Pilipinas"],
        "cover_narr": "Sa yunit na ito, matututo kang magtanong ng presyo, tumawad, magbayad, gumamit ng ATM, at magpadala "
                      "ng pera sa Pilipinas.",
        "goals": ["Magtanong ng presyo at magbayad", "Tumawad nang magalang", "Gumamit ng ATM", "Magpadala ng pera sa Pilipinas"],
        "points": [
            {"title": "Pattern", "lines": ["……多少錢？  ·  太貴了，可以便宜一點嗎？", "我要匯款回菲律賓  ·  ……是多少？"],
             "narr": "Ito ang mga pattern: magkano ito, masyadong mahal, puwede bang mas mura, gusto kong magpadala ng pera "
                     "sa Pilipinas, at ano ang halaga o numero."},
            {"title": "Bigkas", "lines": ["一千 yìqiān · 一百 yìbǎi · 一次 yí cì", "匯率 huìlǜ  ·  便宜 piányi"],
             "narr": "Pansinin: sa yi qian at yi bai, ikaapat na tono ang yi, at sa yi ci, ikalawang tono. "
                     "Sa salitang hui lü, isulat ang ü pagkatapos ng l."},
        ],
        "roles": "A = Anna   B = Teller",
        "scene": "Pakinggan ang usapan sa remittance center. Magpapadala si Anna ng pera sa kanyang pamilya. "
                 "Ulitin ang bawat linya pagkatapos ng dalawang beses.",
        "culture": {"lines": ["塊 ang sinasabi, 元 ang isinusulat.", "Itago ang resibo (發票), lottery ticket din ito.",
                              "Lisensyadong bangko lang · Huwag ibigay ang PIN kaninuman."],
                    "narr": "Paalala. Kuai ang sinasabi para sa dolyar, at yuan ang isinusulat. Itago ang resibo, dahil lottery "
                            "ticket din ito. Magpadala lang ng pera sa lisensyadong bangko o remittance company. At huwag sabihin "
                            "kaninuman ang PIN ng iyong ATM, kahit sa ahente o amo."},
    },
    9: {
        "cover": ["Oras ng pasok, uwi at shift", "Intindihin ang utos · Humiling na ulitin"],
        "cover_narr": "Sa yunit na ito, matututo kang magsabi ng oras ng pasok, uwi, at shift, umintindi at sumagot sa simpleng "
                      "utos ng supervisor, at humiling na ulitin kapag hindi mo naintindihan.",
        "goals": ["Masabi ang oras ng pasok, uwi at shift", "Maintindihan ang simpleng utos ng supervisor",
                  "Mag-report kapag tapos na ang gawain", "Humiling na ulitin kapag hindi naintindihan"],
        "points": [
            {"title": "Pattern", "lines": ["請 + gawain  ·  先……再……", "我做完了  ·  等一下"],
             "narr": "Ito ang mga pattern: pakigawa ang isang bagay, gawin muna ito saka iyon, tapos ko na, at sandali lang."},
            {"title": "Bigkas", "lines": ["等一下 děng yíxià  ·  再一次 zài yí cì", "組長 zǔzhǎng: z hindi baluktot · zh baluktot"],
             "narr": "Pansinin: sa deng yi xia at zai yi ci, ikalawang tono ang yi. Sa zu zhang, huwag ibaluktot ang dila "
                     "sa z, pero ibaluktot sa zh."},
        ],
        "roles": "A = Supervisor   B = Mark",
        "scene": "Pakinggan ang usapan. Nagbibigay ng utos ang supervisor kay Mark sa trabaho. "
                 "Ulitin ang bawat linya pagkatapos ng dalawang beses.",
        "culture": {"lines": ["Mag-clock in bago magsimula; tumawag kung mahuhuli.",
                              "Sumagot ng 好的 o 知道了, at mag-report kapag tapos.",
                              "Hindi naintindihan? Magtanong, huwag manghula.  ·  辛苦了"],
                    "narr": "Paalala. Mahalaga ang pagiging nasa oras sa trabaho sa Taiwan. Mag-clock in bago magsimula, at tumawag "
                            "muna kung mahuhuli. Kapag may utos ang supervisor, sumagot ng hao de o zhi dao le, at mag-report "
                            "kapag tapos na. Kung hindi mo naintindihan, magtanong at huwag manghula, dahil mas delikado ang maling hula."},
    },
    10: {
        "cover": ["Mga karaniwang babala · Protective gear", "Sumigaw at mag-report kapag may aksidente"],
        "cover_narr": "Sa yunit na ito, matututo kang bumasa ng mga karaniwang babala, malaman kung anong protective gear ang "
                      "isusuot, at sumigaw at mag-report kapag may nasaktan o may sunog.",
        "goals": ["Mabasa ang mga karaniwang babala", "Malaman kung anong protective gear ang isusuot",
                  "Sumigaw ng babala kapag may panganib", "Mag-report kapag may nasaktan o may sunog"],
        "points": [
            {"title": "Mga babala", "lines": ["危險 delikado · 禁止 bawal · 出口 labasan", "小心地滑 mag-ingat, madulas"],
             "narr": "Ito ang mga karaniwang babala: wei xian, ibig sabihin delikado; jin zhi, bawal; chu kou, labasan; "
                     "at xiao xin di hua, mag-ingat, madulas."},
            {"title": "Pattern", "lines": ["一定要戴安全帽  ·  別／不要 + gawain", "小心 + bagay  ·  著火了！"],
             "narr": "Ito ang mga pattern: kailangang gawin ang isang bagay, huwag gawin ang isang bagay, mag-ingat sa isang bagay, at may sunog."},
            {"title": "Bigkas", "lines": ["一定 yídìng · 不要 búyào · 著火 zháohuǒ", "危險 wéixiǎn · 流血 liúxiě (Taiwan)"],
             "narr": "Pansinin: sa yi ding at bu yao, ikalawang tono ang yi at bu dahil ikaapat na tono ang kasunod."},
        ],
        "roles": "A = Supervisor   B = Mark",
        "scene": "Pakinggan ang usapan. Pinapaalalahanan ng supervisor si Mark tungkol sa kaligtasan sa makina. "
                 "Ulitin ang bawat linya pagkatapos ng dalawang beses.",
        "culture": {"lines": ["Walang helmet o gloves: puwedeng multahan o pauwiin.",
                              "May problema ang makina? Pindutin ang stop, saka mag-report.",
                              "Laging i-report ang pinsala (occupational injury insurance)."],
                    "narr": "Paalala. Mahigpit ang patakaran sa kaligtasan sa Taiwan, at puwede kang multahan o pauwiin kapag walang "
                            "helmet o gloves. Kapag may problema ang makina, pindutin muna ang stop button saka mag-report, at huwag "
                            "itong ayusin nang mag-isa. Laging i-report ang pinsala, dahil puwede kang mag-claim ng insurance."},
    },
    11: {
        "cover": ["Payslip, overtime at mga kaltas", "Sick leave, personal leave at day off"],
        "cover_narr": "Sa yunit na ito, matututo kang umintindi ng payslip, magtanong tungkol sa overtime at mga kaltas, humingi "
                      "ng leave, at magsabi ng iyong day off.",
        "goals": ["Maintindihan ang nakasulat sa payslip", "Magtanong tungkol sa overtime pay at mga kaltas",
                  "Humingi ng sick leave o personal leave", "Sabihin kung anong araw ang day off"],
        "points": [
            {"title": "Pattern", "lines": ["我想請假 + oras  ·  ……好像不對", "為什麼……？  ·  每個月 + petsa + 發薪水"],
             "narr": "Ito ang mga pattern: gusto kong mag-leave, parang hindi tama ang isang bagay, bakit, at tuwing anong petsa ang sahod."},
            {"title": "Bigkas", "lines": ["不對 bú duì  ·  一天 yì tiān", "加班費 jiābānfèi: tatlong malinaw na pantig"],
             "narr": "Pansinin: sa bu dui, ikalawang tono ang bu. At bigkasin nang malinaw ang tatlong pantig ng jia ban fei."},
        ],
        "roles": "A = Anna   B = Amo",
        "scene": "Pakinggan ang usapan. Humihingi ng leave si Anna at nagtatanong tungkol sa kanyang overtime pay. "
                 "Ulitin ang bawat linya pagkatapos ng dalawang beses.",
        "culture": {"lines": ["Dapat bayaran ang overtime.",
                              "Payslip: basic wage · overtime · kaltas (insurance, pagkain, tirahan)",
                              "Hindi maintindihan? Magtanong sa ahente o tumawag sa 1955."],
                    "narr": "Paalala. Dapat bayaran ang overtime sa Taiwan. Nakasulat sa payslip ang basic wage, overtime pay, at "
                            "mga kaltas. Kung hindi mo maintindihan, magtanong sa ahente o tumawag sa one nine five five. Magpaalam "
                            "nang maaga kapag magle-leave, at magdala ng medical certificate kapag may sakit."},
    },
    12: {
        "name_narr": "Pag-aalaga, unang bahagi: Paggising, Pagkain at Gamot",
        "cover": ["Gisingin at tulungang umupo ang matanda", "Pagpapakain at pagpapaalala sa gamot"],
        "cover_narr": "Sa yunit na ito, matututo kang gisingin ang matanda, tulungan siyang umupo at maghilamos, pakainin siya, "
                      "paalalahanan sa gamot, at tanungin ang kanyang pakiramdam.",
        "goals": ["Gisingin ang matanda at tulungan siyang umupo", "Tulungan sa pagsisipilyo at paghihilamos",
                  "Pakainin at paalalahanan sa pag-inom ng gamot", "Tanungin kung maayos ang pakiramdam niya"],
        "points": [
            {"title": "Pattern", "lines": ["我扶您 + gawain  ·  慢慢吃", "飯前／飯後吃藥  ·  您要不要……？"],
             "narr": "Ito ang mga pattern: aalalayan ko po kayo, dahan-dahan lang po, inumin ang gamot bago o pagkatapos "
                     "kumain, at gusto po ba ninyo ng isang bagay."},
            {"title": "Bigkas", "lines": ["要不要 yào bú yào  ·  不舒服 bù shūfu", "女兒 nǚ'ér: may kudlit"],
             "narr": "Pansinin: sa yao bu yao, ikalawang tono ang bu. Sa bu shu fu, ikaapat na tono ang bu."},
        ],
        "roles": "A = Anna   B = Lola",
        "scene": "Pakinggan ang usapan. Inaalagaan ni Anna si Lola sa umaga. Ulitin ang bawat linya pagkatapos ng dalawang beses.",
        "culture": {"lines": ["Gamitin ang 您 sa matatanda: 阿公 · 阿嬤", "Gamot: sundin ang oras at dami sa lalagyan.",
                              "Paupuin nang maayos at pakainin nang dahan-dahan."],
                    "narr": "Paalala. Gamitin ang magalang na nin kapag kinakausap ang matatanda. Ibigay ang gamot ayon sa oras at "
                            "dami na nakasulat sa lalagyan, at huwag dagdagan o bawasan. Mabagal lumunok ang matatanda, kaya "
                            "paupuin sila nang maayos at pakainin nang dahan-dahan. Sabihin sa pamilya ang anumang pagbabago."},
    },
    13: {
        "name_narr": "Pag-aalaga, ikalawang bahagi: Pagpapaligo, Pagbabanyo, Pagbaling at Blood Pressure",
        "cover": ["Pagpapaligo, diaper at pagbabanyo", "Pagbaling · Blood pressure at temperatura"],
        "cover_narr": "Sa yunit na ito, matututo kang tumulong sa pagpapaligo at pagbabanyo, magbaling at magtapik ng likod, "
                      "sumukat ng blood pressure at temperatura, at mag-report sa pamilya.",
        "goals": ["Tumulong sa pagpapaligo at pagbabanyo", "Magpalit ng diaper at magbaling ng nakaratay",
                  "Sumukat at magtala ng blood pressure at temperatura", "Mag-report sa pamilya tungkol sa kalagayan"],
        "points": [
            {"title": "Pattern", "lines": ["我幫您 + gawain  ·  有點高", "要不要 + gawain？  ·  如果……，就……"],
             "narr": "Ito ang mga pattern: tutulungan ko po kayo, medyo mataas, gusto po ba ninyo, at kung ganito, gagawin ito."},
            {"title": "Bigkas", "lines": ["一百四十 yìbǎi sìshí  ·  有點 yǒudiǎn → yóudiǎn",
                                          "咳嗽 késòu  ·  血壓 xiěyā (karaniwang usapan)"],
             "narr": "Pansinin: yi bai si shi. Sa you dian, dalawang ikatlong tono, kaya ang una ay binibigkas na ikalawang tono."},
        ],
        "roles": "A = Anna   B = Ms. Chen",
        "scene": "Pakinggan ang usapan. Nag-uulat si Anna kay Ms. Chen tungkol sa kalagayan ni Lola. "
                 "Ulitin ang bawat linya pagkatapos ng dalawang beses.",
        "culture": {"lines": ["Subukan ang tubig at isara ang pinto bago magpaligo.", "Ibaling ang nakaratay mga bawat 2 oras.",
                              "Natumba? Huwag agad itayo. Tingnan muna, saka tumawag."],
                    "narr": "Paalala. Subukan muna ang tubig at isara ang pinto at bintana bago magpaligo, para igalang ang privacy "
                            "ng matanda. Ibaling ang nakaratay mga bawat dalawang oras para maiwasan ang bedsore. Kapag natumba ang "
                            "matanda, huwag agad itayo. Tingnan muna kung may pinsala, saka tawagin ang pamilya o tumawag sa one one nine."},
    },
    14: {
        "cover": ["Paglilinis, paglalaba at pagluluto", "Pag-aalaga at paghatid-sundo ng bata"],
        "cover_narr": "Sa yunit na ito, matututo kang umintindi ng mga gawaing-bahay, magsabi kung ano ang natapos mo, "
                      "magtanong tungkol sa paglalaba at pagluluto, at maghatid-sundo ng bata.",
        "goals": ["Maintindihan ang mga gawaing-bahay na iniuutos", "Sabihin kung ano ang natapos mo",
                  "Magtanong kung paano maglalaba at ano ang lulutuin", "Maghatid-sundo ng bata"],
        "points": [
            {"title": "Pattern", "lines": ["先……再……  ·  衣服要晾在陽台", "掃好了  ·  ……還是……？"],
             "narr": "Ito ang mga pattern: gawin muna ito saka iyon, saan dapat gawin ang isang bagay, tapos na ang isang gawain, "
                     "at ito ba o iyon."},
            {"title": "Bigkas", "lines": ["掃地 sǎodì  ·  掃把 sàobǎ", "和 hàn (usapan sa Taiwan)  ·  寶寶 bǎobǎo → báobǎo"],
             "narr": "Pansinin: magkaiba ang tono ng sao sa sao di at sa sao ba. Sa Taiwan, madalas bigkasin ang he na han sa usapan."},
        ],
        "roles": "A = Anna   B = Ma'am",
        "scene": "Pakinggan ang usapan. Itinatanong ni Anna sa kanyang amo ang mga gawain ngayong araw. "
                 "Ulitin ang bawat linya pagkatapos ng dalawang beses.",
        "culture": {"lines": ["Maghubad ng sapatos sa pinto.", "Magkahiwalay ang basahan sa kusina at banyo.",
                              "Huwag iwanang mag-isa ang bata · Patayin ang gas."],
                    "narr": "Paalala. Maghubad ng sapatos sa pinto ng bahay sa Taiwan. Magkahiwalay ang basahan sa kusina at sa "
                            "banyo. Huwag iwanang mag-isa sa bahay ang bata, at huwag pagbuksan ng pinto ang hindi kilala. "
                            "Patayin ang gas bago umalis sa kusina."},
    },
    15: {
        "cover": ["Production line · Pag-report ng sirang makina", "Pag-iimpake, label at kargamento"],
        "cover_narr": "Sa yunit na ito, matututo kang magsalita tungkol sa production line, mag-report ng sirang makina at "
                      "depektibong produkto, at umintindi ng utos sa pag-iimpake at paglalagay ng label.",
        "goals": ["Masabi ang mga bagay at gawain sa production line", "Mag-report ng sirang makina",
                  "Mag-report ng bilang ng depektibong produkto", "Maintindihan ang utos sa pag-iimpake at label"],
        "points": [
            {"title": "Pattern", "lines": ["……卡住了／壞了  ·  …… + 放 + lugar", "一箱放 + bilang + 個  ·  先……，再……"],
             "narr": "Ito ang mga pattern: na-jam o sira na ang isang bagay, ilagay ito sa isang lugar, ilang piraso sa isang "
                     "kahon, at gawin muna ito saka iyon."},
            {"title": "Bigkas", "lines": ["一箱 yì xiāng  ·  一直 yìzhí", "不良品 bù liángpǐn  ·  品質 pǐnzhí (Taiwan)"],
             "narr": "Pansinin: sa yi xiang at yi zhi, ikaapat na tono ang yi. Sa bu liang pin, ikaapat na tono ang bu dahil "
                     "ikalawang tono ang kasunod."},
        ],
        "roles": "A = Supervisor   B = Mark",
        "scene": "Pakinggan ang usapan. Nag-uulat si Mark sa supervisor tungkol sa makinang na-jam. "
                 "Ulitin ang bawat linya pagkatapos ng dalawang beses.",
        "culture": {"lines": ["良品 maayos · 不良品 depektibo: huwag paghaluin.",
                              "Na-jam? I-shut down muna. Huwag ipasok ang kamay.",
                              "Mabigat? Gumamit ng trolley; tuhod ang ibaluktot."],
                    "narr": "Paalala. Ihiwalay ang depektibong produkto at huwag ihalo sa maayos. Kapag na-jam ang makina, "
                            "i-shut down muna bago hawakan, at huwag ipasok ang kamay sa loob. Sa mabibigat, gumamit ng trolley "
                            "o magpatulong, at tuhod ang ibaluktot, hindi ang likod."},
    },
    16: {
        "cover": ["Bukid, greenhouse at manukan", "Pagdidilig, pag-aani · Proteksyon sa init at pesticide"],
        "cover_narr": "Sa yunit na ito, matututo kang magsalita tungkol sa trabaho sa bukid at greenhouse, umintindi ng utos "
                      "sa pagdidilig at pag-aani, at protektahan ang sarili laban sa init at pesticide.",
        "goals": ["Makapagsalita tungkol sa bukid, greenhouse at manukan",
                  "Maintindihan ang utos sa pagdidilig at paglalagay ng pataba",
                  "Maintindihan ang utos sa pagbubunot ng damo at pag-aani",
                  "Protektahan ang sarili laban sa heatstroke at pesticide"],
        "points": [
            {"title": "Pattern", "lines": ["早上先澆水  ·  …… + 可以採了", "要戴 + protective gear  ·  小心 + panganib"],
             "narr": "Ito ang mga pattern: diligan muna sa umaga, puwede nang anihin, kailangang magsuot ng proteksyon, "
                     "at mag-ingat sa isang panganib."},
            {"title": "Bigkas", "lines": ["草 cǎo · 採 cǎi: ang c ay parang \"ts\" na may hangin",
                                          "鋤頭 chútou  ·  和 hàn (usapan sa Taiwan)"],
             "narr": "Pansinin: ang c sa cao at cai ay may hangin, parang ts. Neutral ang huling pantig ng chu tou."},
        ],
        "roles": "A = Amo   B = Ming",
        "scene": "Pakinggan ang usapan. Nagbibigay ng utos ang amo kay Ming sa bukid. "
                 "Ulitin ang bawat linya pagkatapos ng dalawang beses.",
        "culture": {"lines": ["Mainit sa tanghali: magtrabaho sa umaga o hapon, uminom ng tubig.",
                              "Pesticide: mask at gloves; maghugas at magpalit ng damit.",
                              "Bago ang bagyo: itali ang greenhouse at iligpit ang gamit."],
                    "narr": "Paalala. Mainit ang tag-init sa Taiwan, kaya mas mabuting magtrabaho sa umaga o hapon, magpahinga sa "
                            "tanghali, at uminom ng maraming tubig. Laging magsuot ng mask at gloves kapag nag-i-spray ng pesticide, "
                            "at maghugas ng kamay at magpalit ng damit pagkatapos. Bago dumating ang bagyo, tumulong na itali ang "
                            "greenhouse at iligpit ang mga kagamitan."},
    },
    17: {
        "cover": ["Sabihin kung saan masakit · Magpa-register sa klinika", "Basahin ang lalagyan ng gamot · Allergy"],
        "cover_narr": "Sa yunit na ito, matututo kang magsabi kung saan masakit at ano ang nararamdaman mo, magpa-register "
                      "sa klinika, umintindi ng lalagyan ng gamot, at magsabi ng iyong allergy.",
        "goals": ["Sabihin kung saan masakit at ano ang nararamdaman", "Magpa-register sa klinika",
                  "Maintindihan ang nakasulat sa lalagyan ng gamot", "Sabihin kung saan ka allergic"],
        "points": [
            {"title": "Pattern", "lines": ["我頭痛  ·  我有一點 + sintomas", "一天吃幾次？  ·  我對……過敏"],
             "narr": "Ito ang mga pattern: masakit ang aking ulo, medyo may sintomas ako, ilang beses sa isang araw iinumin, "
                     "at allergic ako sa isang bagay."},
            {"title": "Bigkas", "lines": ["一天三次 yì tiān sān cì  ·  有一點 yǒu yìdiǎn", "耳朵 ěrduo  ·  驗血 yànxiě (Taiwan)"],
             "narr": "Pansinin: sa yi tian san ci at you yi dian, ikaapat na tono ang yi. Neutral ang huling pantig ng er duo."},
        ],
        "roles": "A = Anna   B = Klinika / Doktor",
        "scene": "Pakinggan ang usapan sa klinika. Nagpapatingin si Anna sa doktor. "
                 "Ulitin ang bawat linya pagkatapos ng dalawang beses.",
        "culture": {"lines": ["Dalhin ang NHI card (健保卡).", "Lalagyan ng gamot: ilang beses · bago o pagkatapos kumain.",
                              "May sakit? Sabihan ang amo; magdala ng medical certificate."],
                    "narr": "Paalala. Dalhin ang iyong NHI card kapag magpapatingin sa doktor sa Taiwan. Sa klinika, kadalasan "
                            "maliit na registration fee at co-payment lang ang babayaran. Nakasulat sa lalagyan ng gamot kung ilang "
                            "beses sa isang araw at kung bago o pagkatapos kumain. Kapag may sakit, sabihan ang amo at magdala "
                            "ng medical certificate."},
    },
    18: {
        "cover": ["Charger, Wi-Fi at video call sa pamilya", "Weather forecast at typhoon day"],
        "cover_narr": "Sa yunit na ito, matututo kang makihiram ng charger, magtanong ng password ng Wi-Fi, makipag-video call "
                      "sa pamilya, at umintindi ng balita tungkol sa panahon at bagyo.",
        "goals": ["Makihiram ng charger at itanong ang password ng Wi-Fi", "Makipag-video call at mag-message sa pamilya",
                  "Maintindihan ang weather forecast", "Maintindihan ang balita tungkol sa typhoon day"],
        "points": [
            {"title": "Pattern", "lines": ["可以充電嗎？  ·  ……的密碼是什麼？", "要下雨了  ·  明天有颱風"],
             "narr": "Ito ang mga pattern: puwede bang mag-charge, ano ang password, uulan na, at may bagyo bukas."},
            {"title": "Bigkas", "lines": ["沒電了 méi diàn le  ·  女兒 nǚ'ér", "颱風 táifēng: f = ngipin sa ibabang labi  ·  訊息 xùnxí"],
             "narr": "Pansinin: sa tai feng, idampi nang bahagya ang ngipin sa itaas sa ibabang labi para sa f."},
        ],
        "roles": "A = Kasama   B = Anna",
        "scene": "Pakinggan ang usapan. Nag-uusap si Anna at ang kanyang kasama tungkol sa bagyo bukas. "
                 "Ulitin ang bawat linya pagkatapos ng dalawang beses.",
        "culture": {"lines": ["停班停課 = walang pasok sa trabaho at paaralan.",
                              "Bagyo: manatili sa loob; maghanda ng tubig, pagkain, flashlight.",
                              "Isipin ang oras kapag tumatawag sa dorm."],
                    "narr": "Paalala. Madalas tamaan ng bagyo ang Taiwan mula tag-init hanggang taglagas, at nag-aanunsyo ang "
                            "gobyerno kapag walang pasok sa trabaho at paaralan, kaya makinig sa balita. Manatili sa loob kapag may "
                            "bagyo, maghanda ng tubig, pagkain, at flashlight, at i-charge ang telepono."},
    },
    19: {
        "cover": ["Tumawag sa 119 at 110", "Humingi ng tulong · Karapatan ng manggagawa (1955)"],
        "cover_narr": "Sa yunit na ito, matututo kang tumawag para sa ambulansya at pulis, sabihin ang address at ang nangyari, "
                      "at malaman ang iyong mga karapatan bilang manggagawa.",
        "goals": [("Tumawag sa 119 para sa ambulansya at sunog", "Tumawag sa one one nine para sa ambulansya at sunog"),
                  ("Tumawag sa 110 para sa pulis", "Tumawag sa one one zero para sa pulis"),
                  "Sabihin ang address at ang nangyari",
                  ("Malaman ang 1955 labor hotline", "Malaman ang one nine five five labor hotline")],
        "points": [
            {"title": "Pattern", "lines": ["請叫救護車  ·  我的……被偷了", "這裡是 + address  ·  我要申訴／報警"],
             "narr": "Ito ang mga pattern: pakitawag ng ambulansya, ninakaw ang aking gamit, ito ang address, at gusto kong "
                     "magreklamo o tumawag ng pulis."},
            {"title": "Bigkas", "lines": ["一一九 yī yī jiǔ: isa-isang basahin ang numero", "不能 bù néng  ·  拜託 bàituō"],
             "narr": "Basahin ang numero ng telepono nang isa-isa, at unang tono ang yi. Sa bu neng, ikaapat na tono ang bu."},
        ],
        "roles": "A = 119   B = Anna",
        "scene": "Pakinggan ang usapan. Tumawag si Anna para sa ambulansya dahil natumba si Lolo. "
                 "Ulitin ang bawat linya pagkatapos ng dalawang beses.",
        "culture": {"lines": ["119 sunog at ambulansya · 110 pulis · 1955 labor hotline",
                              "Libre, 24 oras, may English. MECO: tulong sa mga Pilipino.",
                              "Sinaktan, kinuha ang dokumento o mali ang sahod? Humingi ng tulong."],
                    "narr": "Paalala. Sa Taiwan, ang one one nine ay para sa sunog at ambulansya, ang one one zero ay pulis, at ang "
                            "one nine five five ay hotline ng Ministry of Labor. Libre ito, bukas buong araw at gabi, at may English. "
                            "Tumutulong din ang MECO sa mga Pilipino. Kapag sinaktan ka, kinuha ang dokumento mo, o mali ang sahod "
                            "mo, humingi ng tulong. Huwag matakot."},
    },
    20: {
        "cover": ["Sagutin ang tanong ng employer sa panayam", "Edad · Pamilya · Pinag-aralan · Karanasan"],
        "cover_narr": "Sa yunit na ito, matututo kang sumagot sa mga karaniwang tanong ng employer sa panayam: ang iyong "
                      "edad, pamilya, pinag-aralan, taas at timbang, at karanasan sa trabaho. Matututo ka ring magtanong "
                      "nang magalang at magpasalamat.",
        "goals": ["Magpakilala: pangalan, edad at nasyonalidad", "Sagutin ang tanong tungkol sa asawa at mga anak",
                  "Sabihin ang pinag-aralan, taas, timbang at karanasan", "Magtanong nang magalang at magpasalamat sa dulo"],
        "points": [
            {"title": "Pattern", "lines": ["我今年 + numero + 歲  ·  我照顧過……", "我有三年的經驗  ·  請您多多照顧"],
             "narr": "Ito ang mga pattern: ako ay ilang taong gulang ngayong taon, naalagaan ko na ang isang tao, may "
                     "tatlong taon akong karanasan, at sana po ay gabayan ninyo ako."},
            {"title": "Bigkas", "lines": ["一百五十八 yìbǎi wǔshíbā  ·  第一次 dì-yī cì", "照顧過 zhàogùguo: neutral ang 過"],
             "narr": "Pansinin: sa yi bai wu shi ba, ikaapat na tono ang yi. Sa di yi ci, unang tono ang yi dahil "
                     "pagkakasunod-sunod ito. Neutral ang guo sa zhao gu guo."},
        ],
        "roles": "A = Ma'am (employer)   B = Anna",
        "scene": "Pakinggan ang panayam. Ini-interview ng employer si Anna sa video call. "
                 "Ulitin ang bawat linya pagkatapos ng dalawang beses.",
        "culture": {"lines": ["Video call: tahimik at maliwanag na lugar · maayos na damit",
                              "Hindi naintindihan? Sabihin: 請再說一次",
                              "Sa dulo, magtanong tungkol sa trabaho."],
                    "narr": "Paalala. Madalas mag-interview sa video call ang mga employer sa Taiwan. Pumili ng tahimik at "
                            "maliwanag na lugar, at magbihis nang maayos. Kapag hindi mo naintindihan ang tanong, sabihin ang "
                            "qing zai shuo yi ci. At sa dulo, magtanong ng isang bagay tungkol sa trabaho. Makikita ng "
                            "employer na seryoso ka."},
    },
    21: {
        "cover": ["Pampalasa, gamit sa kusina at paraan ng pagluluto", "Panlasa ng pamilya · Tirang pagkain"],
        "cover_narr": "Sa yunit na ito, matututo kang makilala ang mga pampalasa at gamit sa kusina, umintindi ng utos sa "
                      "pagluluto, magluto ayon sa panlasa ng pamilya, at magtabi ng tirang pagkain.",
        "goals": ["Makilala ang mga pampalasa at gamit sa kusina", "Maintindihan ang utos: hugasan, hiwain, pasingawan, iprito",
                  "Magluto ayon sa panlasa at ipatikim sa amo", "Itabi nang tama ang tirang pagkain"],
        "points": [
            {"title": "Pattern", "lines": ["魚用蒸的  ·  鹽少放一點", "您吃吃看  ·  先洗再切"],
             "narr": "Ito ang mga pattern: pasingawan ang isda, bawasan ang asin, tikman po ninyo, at hugasan muna bago "
                     "hiwain."},
            {"title": "Bigkas", "lines": ["吃吃看 chīchi kàn  ·  盛飯 chéng fàn (hindi shèng)", "滷 lǔ: ikatlong tono  ·  醬油 jiàngyóu"],
             "narr": "Pansinin: sa chi chi kan, neutral ang ikalawang chi. Sa cheng fan, cheng ang basa at hindi sheng. "
                     "Ikatlong tono ang lu."},
        ],
        "roles": "A = Ma'am   B = Anna",
        "scene": "Pakinggan ang usapan sa kusina. Pinag-uusapan ni Ma'am at ni Anna ang lulutuin para sa hapunan. "
                 "Ulitin ang bawat linya pagkatapos ng dalawang beses.",
        "culture": {"lines": ["Karaniwang may sabaw · ihain nang mainit", "Matatanda: kaunting asin at mantika, malambot",
                              "Hilaw na karne, ihiwalay sa luto · takpan ang tira"],
                    "narr": "Paalala. Karaniwang may sabaw ang lutong-bahay sa Taiwan, at dapat ihain nang mainit. "
                            "Kadalasang kailangan ng matatanda ang mas kaunting asin at mantika, at mas malambot na pagkain. "
                            "Unahing sandukan ng kanin ang matatanda. Ihiwalay ang hilaw na karne sa lutong pagkain, at "
                            "takpan ang tira bago ilagay sa ref."},
    },
    22: {
        "cover": ["Unang araw sa bahay ng amo", "Mga bilin · Magpaalam bago lumabas"],
        "cover_narr": "Sa yunit na ito, matututo kang bumati sa pamilya sa unang araw, itabi ang iyong bagahe, tandaan ang "
                      "mga bilin ng amo, at magpaalam bago lumabas.",
        "goals": ["Bumati at itabi ang bagahe sa unang araw", "Tandaan ang mga bilin: oras ng gamot at patakaran sa bahay",
                  "Magpaalam bago lumabas ng bahay", "Sabihin kung anong oras ka babalik"],
        "points": [
            {"title": "Pattern", "lines": ["我可以出去一下嗎？  ·  十點以前回來", "先確定……  ·  不要忘記……"],
             "narr": "Ito ang mga pattern: puwede po ba akong lumabas sandali, bumalik bago mag-alas-diyes, siguraduhin "
                     "muna, at huwag kalimutan."},
            {"title": "Bigkas", "lines": ["出去一下 chūqù yíxià  ·  不要 búyào", "睡著 shuìzháo  ·  忘記 wàngjì: dalawang ikaapat na tono"],
             "narr": "Pansinin: sa yi xia at bu yao, ikalawang tono ang yi at bu dahil ikaapat na tono ang kasunod. Sa "
                     "shui zhao, zhao ang basa. Dalawang ikaapat na tono ang wang ji."},
        ],
        "roles": "A = Ma'am   B = Anna",
        "scene": "Pakinggan ang usapan. Unang araw ni Anna sa bahay ng amo, at ipinapakita ni Ma'am ang kuwarto at ang "
                 "mga bilin. Ulitin ang bawat linya pagkatapos ng dalawang beses.",
        "culture": {"lines": ["Bago lumabas: sabihin kung saan at anong oras babalik",
                              "Sundin ang nakasanayan ng pamilya · magtanong",
                              "Day off: nasa kontrata · makipag-usap sa amo at ahensya"],
                    "narr": "Paalala. Kapag nakatira ka sa bahay ng amo, laging sabihin kung saan ka pupunta at anong oras "
                            "ka babalik bago lumabas. Sundin ang nakasanayan ng pamilya, at magtanong kapag hindi sigurado. "
                            "May day off sa iyong kontrata. Makipag-usap sa amo at sa ahensya para malinaw ang ayos."},
    },
    23: {
        "vocab_intro": "Narito ang mahahalagang salitang babalikan natin mula sa lahat ng yunit. Pakinggan at ulitin.",
        "cover": ["Balik-aral sa mahahalagang salita at pattern", "Pagsasanay para sa TOCFL Novice"],
        "cover_narr": "Ito ang huling yunit. Babalikan natin ang pinakamahahalagang salita at pattern, at magsasanay tayo "
                      "para sa pagsusulit.",
        "goals": ["Balikan ang mahahalagang salita mula sa lahat ng yunit", "Sagutan ang tanong sa pakikinig at pagbasa",
                  "Magpakilala at sabihin ang oras ng trabaho", "Ipaliwanag ang emergency at problema sa sahod"],
        "points_title": "Pagsusulit at Balik-aral sa Pinyin",
        "points": [
            {"title": "Paraan ng pagsusulit", "lines": ["Itugma ang babala: 危險 · 禁止吸菸 · 出口",
                                                        "Makinig at pumili ng larawan · Basahin ang pinyin · Roleplay"],
             "narr": "Sa pagsusulit, itutugma mo ang babala sa kahulugan, makikinig at pipili ng larawan, babasahin nang "
                     "malakas ang pangungusap mula sa pinyin, at magro-roleplay nang magkapareha."},
            {"title": "Balik-aral sa pinyin", "lines": ["Ika-3 + ika-3: nananatili ang marka · 不 at 一: nagbabago",
                                                        "Neutral: walang marka · j q x y + ü → u · kudlit bago a, o, e"],
             "narr": "Balikan ang pinyin. Nananatili ang marka ng dalawang magkasunod na ikatlong tono. Nagbabago ang bu at yi "
                     "ayon sa kasunod na tono. Walang marka ang neutral na tono. Ang ü pagkatapos ng j, q, x, y ay isinusulat "
                     "na u. At maglagay ng kudlit bago ang pantig na nagsisimula sa a, o, e."},
        ],
        "roles": "A = Guro   B = Anna",
        "scene": "Pakinggan ang pagsasanay sa pagsasalita. Tinatanong ng guro si Anna, gaya ng sa pagsusulit. "
                 "Ulitin ang bawat linya pagkatapos ng dalawang beses.",
        "culture": {"lines": ["Simula pa lang ang pagsusulit.", "Magsalita ng kaunting Chinese araw-araw.",
                              "Hindi naintindihan? Sabihin: 請再說一次"],
                    "narr": "Tandaan, simula pa lang ang pagsusulit. Magsalita ng kaunting Chinese araw-araw sa Taiwan, at kapag "
                            "hindi mo naintindihan, sabihin ang qing zai shuo yi ci. Matutuwa ang mga tao na tumulong sa iyo."},
    },
}
