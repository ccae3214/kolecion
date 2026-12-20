// 中文 A1 課程（菲律賓移工版）補充單元 20–22（雇主面試、廚房、到雇主家第一天）。每行：中文 | 拼音 | English | Filipino
// 排在第 19 單元後面、總複習（第 23 單元）前面。這三個單元沒有講解影片；總複習沿用原本的 20 號影片（見 HrWorkerLearning.jsx）。
// 改完執行 node scripts/build-mandarin-a1-course.mjs 重新產生 SQL 與 Filipino 字典，再跑 node scripts/check-mandarin-pinyin.mjs。
export default [
  {
    position: 20, hours: 4,
    name: '雇主面試與自我介紹', name_en: 'Employer Interviews & Introducing Yourself', name_tl: 'Panayam sa Employer at Pagpapakilala',
    category: '補充單元', category_en: 'Extra Units', category_tl: 'Karagdagang Aralin',
    topics: '目標：回答雇主面試常問的問題：年齡、婚姻與小孩、學歷、身高體重、工作經驗和會做的事，最後有禮貌地提問和道謝。句型：我今年＋數字＋歲、我＋動作＋過（我照顧過）、我有＋時間＋的經驗、請您多多照顧。發音：「一百五十八」唸 yìbǎi wǔshíbā；「第一次」唸 dì-yī cì；「照顧過」的「過」唸輕聲。文化：台灣雇主常用視訊面試，要找安靜、光線好的地方，穿整齊；聽不懂就說「請再說一次」；最後問一個和工作有關的問題，雇主會覺得你很認真。',
    topics_en: 'Goals: answer common employer interview questions about your age, marriage and children, education, height and weight, work experience and skills, then ask a polite question and say thank you. Patterns: 我今年 + number + 歲, 我 + verb + 過 (我照顧過), 我有 + time + 的經驗, 請您多多照顧. Pronunciation: 一百五十八 is yìbǎi wǔshíbā; 第一次 is dì-yī cì; 照顧過 is zhàogùguo, with a neutral last syllable. Culture: employers in Taiwan often interview by video call, so find a quiet, bright place and dress neatly. Say 請再說一次 if you do not understand. Asking one question about the job at the end shows you are serious.',
    topics_tl: 'Layunin: masagot ang mga karaniwang tanong ng employer sa panayam tungkol sa edad, pag-aasawa at mga anak, pinag-aralan, taas at timbang, karanasan sa trabaho at mga kayang gawin, saka magtanong nang magalang at magpasalamat. Pattern: 我今年 + numero + 歲, 我 + pandiwa + 過 (我照顧過), 我有 + panahon + 的經驗, 請您多多照顧. Bigkas: ang 一百五十八 ay yìbǎi wǔshíbā; ang 第一次 ay dì-yī cì; ang 照顧過 ay zhàogùguo (neutral ang huling pantig). Kultura: madalas mag-interview sa video call ang mga employer sa Taiwan, kaya pumili ng tahimik at maliwanag na lugar at magbihis nang maayos. Sabihin ang 請再說一次 kung hindi naintindihan. Kapag nagtanong ka tungkol sa trabaho sa dulo, makikita ng employer na seryoso ka.',
    examples: `我叫安娜，今年三十二歲，已經結婚，有兩個小孩。 | Wǒ jiào Ānnà, jīnnián sānshí'èr suì, yǐjīng jiéhūn, yǒu liǎng ge xiǎohái. | My name is Anna. I'm 32, already married, with two children. | Ako si Anna, 32 taong gulang, may asawa na at dalawang anak.
我高中畢業，以前在醫院當過三年看護。 | Wǒ gāozhōng bìyè, yǐqián zài yīyuàn dāngguo sān nián kānhù. | I finished high school, and I used to work as a caregiver in a hospital for three years. | Nagtapos ako ng high school, at dati akong caregiver sa ospital nang tatlong taon.
我身高一百五十八公分，體重五十五公斤。 | Wǒ shēngāo yìbǎi wǔshíbā gōngfēn, tǐzhòng wǔshíwǔ gōngjīn. | I am 158 centimeters tall and weigh 55 kilograms. | 158 sentimetro ang taas ko at 55 kilo ang timbang ko.
我第一次來台灣工作，請您多多照顧。 | Wǒ dì-yī cì lái Táiwān gōngzuò, qǐng nín duōduō zhàogù. | This is my first time working in Taiwan. I hope you will look after me. | Unang beses kong magtrabaho sa Taiwan. Sana po ay gabayan ninyo ako.`,
    vocabulary: `面試 | miànshì | job interview | panayam sa trabaho
自我介紹 | zìwǒ jièshào | to introduce oneself | magpakilala
結婚 | jiéhūn | to get married | magpakasal
老大 | lǎodà | eldest child | panganay
學歷 | xuélì | education level | pinag-aralan
高中 | gāozhōng | high school | high school
畢業 | bìyè | to graduate | magtapos
經驗 | jīngyàn | work experience | karanasan sa trabaho
當 | dāng | to work as | magtrabaho bilang
照顧 | zhàogù | to take care of | alagaan
身高 | shēngāo | height | taas
體重 | tǐzhòng | body weight | timbang
公斤 | gōngjīn | kilogram | kilo
公分 | gōngfēn | centimeter | sentimetro
多多照顧 | duōduō zhàogù | please look after me | pakigabayan po ako`,
    dialogue: `A：你好，先自我介紹一下吧。 | Nǐ hǎo, xiān zìwǒ jièshào yíxià ba. | Hello, go ahead and introduce yourself. | Kumusta, pakipakilala muna ang sarili mo.
B：太太好！我叫安娜，今年三十二歲，是菲律賓人。 | Tàitai hǎo! Wǒ jiào Ānnà, jīnnián sānshí'èr suì, shì Fēilǜbīnrén. | Hello, ma'am! My name is Anna. I am 32 and I am Filipino. | Magandang araw po, ma'am! Ako po si Anna, 32 taong gulang, Pilipino.
A：你結婚了嗎？有沒有小孩？ | Nǐ jiéhūn le ma? Yǒu méiyǒu xiǎohái? | Are you married? Do you have children? | May asawa ka na ba? May anak ka ba?
B：結婚了，有兩個小孩，老大十歲。 | Jiéhūn le, yǒu liǎng ge xiǎohái, lǎodà shí suì. | Yes, I am married with two children. The eldest is ten. | Opo, may asawa na ako at dalawang anak. Sampung taong gulang ang panganay.
A：你來台灣以後，小孩要給誰照顧？ | Nǐ lái Táiwān yǐhòu, xiǎohái yào gěi shéi zhàogù? | After you come to Taiwan, who will look after your children? | Pagdating mo sa Taiwan, sino ang mag-aalaga sa mga anak mo?
B：我媽媽會照顧他們。 | Wǒ māma huì zhàogù tāmen. | My mother will look after them. | Ang nanay ko po ang mag-aalaga sa kanila.
A：你以前做過什麼工作？ | Nǐ yǐqián zuòguo shénme gōngzuò? | What work have you done before? | Ano ang naging trabaho mo dati?
B：我在醫院當過看護，有三年的經驗。 | Wǒ zài yīyuàn dāngguo kānhù, yǒu sān nián de jīngyàn. | I worked as a caregiver in a hospital and have three years of experience. | Naging caregiver po ako sa ospital, at may tatlong taon akong karanasan.
A：你照顧過中風的老人嗎？ | Nǐ zhàogùguo zhòngfēng de lǎorén ma? | Have you looked after older people who had a stroke? | Nakapag-alaga ka na ba ng matandang na-stroke?
B：照顧過。翻身、換尿布我都會，也會煮飯。 | Zhàogùguo. Fānshēn, huàn niàobù wǒ dōu huì, yě huì zhǔfàn. | Yes, I have. I can turn them over and change diapers, and I can cook too. | Opo. Kaya ko pong paikutin sila sa higaan at palitan ng diaper, at marunong din akong magluto.
A：好。那你有什麼問題想問我嗎？ | Hǎo. Nà nǐ yǒu shénme wèntí xiǎng wèn wǒ ma? | OK. Is there anything you'd like to ask me? | Sige. May gusto ka bang itanong sa akin?
B：請問阿公幾歲？我第一次來台灣工作，請您多多照顧。 | Qǐngwèn āgōng jǐ suì? Wǒ dì-yī cì lái Táiwān gōngzuò, qǐng nín duōduō zhàogù. | May I ask how old Grandpa is? This is my first time working in Taiwan. I hope you will look after me. | Ilang taon na po si Lolo? Unang beses kong magtrabaho sa Taiwan. Sana po ay gabayan ninyo ako.`,
  },
  {
    position: 21, hours: 4,
    name: '廚房與家常菜', name_en: 'Home Cooking & the Kitchen', name_tl: 'Pagluluto sa Bahay at Kusina',
    category: '補充單元', category_en: 'Extra Units', category_tl: 'Karagdagang Aralin',
    topics: '目標：認識調味料和廚具，聽懂洗、切、蒸、煎、滷的指令，配合家人的口味，請雇主試味道，保存剩菜。句型：……用＋煮法＋的（魚用蒸的）、……少放一點、您吃吃看、先……再……。發音：「吃吃看」的第二個「吃」唸輕聲 chīchi kàn；「盛飯」的「盛」唸 chéng，不唸 shèng；「滷」lǔ 是三聲。文化：台灣的家常菜常有一道湯，飯菜要趁熱上桌；長輩常要少鹽、少油、軟一點；盛飯先給長輩；生肉和煮好的菜要分開放，剩菜要蓋好再放冰箱。',
    topics_en: 'Goals: learn seasonings and kitchen tools, follow instructions to wash, cut, steam, pan-fry and braise, cook to the family\'s taste, ask the employer to taste, and store leftovers. Patterns: …… + 用 + cooking method + 的 (魚用蒸的), ……少放一點, 您吃吃看, 先……再……. Pronunciation: 吃吃看 is chīchi kàn, with a neutral second syllable; 盛飯 is chéng fàn (not shèng); 滷 is lǔ, a 3rd tone. Culture: a Taiwanese home meal usually includes a soup, and food should be served hot. Older people often need less salt, less oil and softer food. Serve rice to the elders first. Keep raw meat apart from cooked food, and cover leftovers before putting them in the refrigerator.',
    topics_tl: 'Layunin: makilala ang mga pampalasa at gamit sa kusina, maintindihan ang utos na maghugas, maghiwa, magpasingaw, magprito at magluto sa toyo, magluto ayon sa panlasa ng pamilya, ipatikim sa amo, at magtabi ng tirang pagkain. Pattern: …… + 用 + paraan ng pagluluto + 的 (魚用蒸的), ……少放一點, 您吃吃看, 先……再……. Bigkas: ang 吃吃看 ay chīchi kàn (neutral ang ikalawang pantig); ang 盛飯 ay chéng fàn (hindi shèng); ang 滷 ay lǔ, ika-3 tono. Kultura: karaniwang may sabaw ang lutong-bahay sa Taiwan, at dapat ihain nang mainit. Kadalasang kailangan ng matatanda ang mas kaunting asin at mantika at mas malambot na pagkain. Unahing sandukan ng kanin ang matatanda. Ihiwalay ang hilaw na karne sa lutong pagkain, at takpan ang tira bago ilagay sa ref.',
    examples: `菜要先洗乾淨，再切喔。 | Cài yào xiān xǐ gānjìng, zài qiē o. | Wash the vegetables well first, then cut them. | Hugasan munang mabuti ang gulay bago hiwain, ha.
這道菜要放一點醬油和糖。 | Zhè dào cài yào fàng yìdiǎn jiàngyóu hàn táng. | This dish needs a little soy sauce and sugar. | Lagyan ng kaunting toyo at asukal ang ulam na ito.
會不會太鹹？您吃吃看。 | Huì bú huì tài xián? Nín chīchi kàn. | Is it too salty? Please have a taste. | Masyado po bang maalat? Tikman po ninyo.
剩下的菜要蓋好，放冰箱。 | Shèngxià de cài yào gàihǎo, fàng bīngxiāng. | Cover the leftovers and put them in the refrigerator. | Takpan ang tirang ulam at ilagay sa ref.`,
    vocabulary: `醬油 | jiàngyóu | soy sauce | toyo
鹽 | yán | salt | asin
醋 | cù | vinegar | suka
油 | yóu | cooking oil | mantika
太白粉 | tàibáifěn | cornstarch | gawgaw
砧板 | zhēnbǎn | cutting board | sangkalan
菜刀 | càidāo | kitchen knife | kutsilyo sa kusina
蒸 | zhēng | to steam | magpasingaw
炸 | zhá | to deep-fry | magprito nang lubog sa mantika
煎 | jiān | to pan-fry | magprito sa kawali
滷 | lǔ | to braise in soy sauce | magluto sa toyo
淡 | dàn | bland; not salty | matabang
味道 | wèidào | taste; flavor | lasa
冷凍庫 | lěngdòngkù | freezer | freezer
解凍 | jiědòng | to thaw | i-defrost
剩下 | shèngxià | to be left over | matira
盛飯 | chéng fàn | to serve rice | magsandok ng kanin`,
    dialogue: `A：今天晚上煮三個菜，再煮一個湯。 | Jīntiān wǎnshang zhǔ sān ge cài, zài zhǔ yí ge tāng. | Tonight, cook three dishes and a soup. | Ngayong gabi, magluto tayo ng tatlong ulam at isang sabaw.
B：好。要煮什麼？ | Hǎo. Yào zhǔ shénme? | OK. What should I cook? | Sige po. Ano po ang lulutuin?
A：魚用蒸的，青菜用炒的，再滷一鍋肉。 | Yú yòng zhēng de, qīngcài yòng chǎo de, zài lǔ yì guō ròu. | Steam the fish, stir-fry the greens, and braise a pot of pork. | Pasingawan ang isda, igisa ang gulay, at magluto ng isang kaldero ng baboy sa toyo.
B：魚在冷凍庫，要先解凍嗎？ | Yú zài lěngdòngkù, yào xiān jiědòng ma? | The fish is in the freezer. Should I thaw it first? | Nasa freezer po ang isda. I-defrost ko po ba muna?
A：對，泡水裡解凍就好。阿公不能吃太鹹，鹽少放一點喔。 | Duì, pào shuǐ lǐ jiědòng jiù hǎo. Āgōng bù néng chī tài xián, yán shǎo fàng yìdiǎn o. | Yes, just thaw it in water. Grandpa can't eat salty food, so go easy on the salt. | Oo, ibabad lang sa tubig para matunaw. Bawal kay Lolo ang maalat, kaya bawasan ang asin, ha.
B：好，我煮淡一點。煮好了，您吃吃看。 | Hǎo, wǒ zhǔ dàn yìdiǎn. Zhǔ hǎo le, nín chīchi kàn. | OK, I'll make it less salty. When it's ready, please taste it. | Sige po, babawasan ko ang alat. Pagkaluto, tikman po ninyo.
A：好，味道剛剛好。剩下的放冰箱，明天中午再吃。 | Hǎo, wèidào gānggāng hǎo. Shèngxià de fàng bīngxiāng, míngtiān zhōngwǔ zài chī. | Good, the taste is just right. Put the leftovers in the fridge for lunch tomorrow. | Ayos, tama lang ang lasa. Ilagay ang tira sa ref para sa tanghalian bukas.
B：好的，我先盛飯給阿公。 | Hǎo de, wǒ xiān chéng fàn gěi āgōng. | OK, I will serve rice to Grandpa first. | Sige po, sasandukan ko muna ng kanin si Lolo.`,
  },
  {
    position: 22, hours: 4,
    name: '到雇主家的第一天', name_en: 'First Day at the Employer\'s Home', name_tl: 'Unang Araw sa Bahay ng Amo',
    category: '補充單元', category_en: 'Extra Units', category_tl: 'Karagdagang Aralin',
    topics: '目標：第一天到雇主家會打招呼、放好行李，記住雇主交代的事（吃藥時間、家裡的規定）；要出門時會先問，說好幾點回來。句型：我可以＋動作＋嗎？（我可以出去一下嗎？）、……以前＋動作（十點以前回來）、先確定……、不要忘記……。發音：「出去一下」唸 chūqù yíxià；「睡著」的「著」唸 zháo；「忘記」wàngjì 是兩個四聲。文化：住在雇主家，出門前一定要先說去哪裡、幾點回來；照雇主家的習慣做事，不懂就問；契約裡有休假的規定，休假怎麼安排可以和雇主、仲介先說清楚。',
    topics_en: 'Goals: greet the family on your first day, put away your luggage, remember instructions such as medicine times and house rules, ask before going out, and agree on when to come back. Patterns: 我可以 + action + 嗎？ (我可以出去一下嗎？), …… + 以前 + action (十點以前回來), 先確定……, 不要忘記……. Pronunciation: 出去一下 is chūqù yíxià; 睡著 is shuìzháo; 忘記 wàngjì has two 4th tones. Culture: when you live in your employer\'s home, always say where you are going and when you will be back before you go out. Follow the family\'s way of doing things and ask when you are not sure. Your contract includes days off; talk with your employer and broker so the arrangement is clear.',
    topics_tl: 'Layunin: bumati sa pamilya sa unang araw, itabi ang bagahe, tandaan ang mga bilin gaya ng oras ng gamot at mga patakaran sa bahay, magpaalam bago lumabas, at magkasundo kung anong oras babalik. Pattern: 我可以 + gawain + 嗎？ (我可以出去一下嗎？), …… + 以前 + gawain (十點以前回來), 先確定……, 不要忘記……. Bigkas: ang 出去一下 ay chūqù yíxià; ang 睡著 ay shuìzháo; dalawang ika-4 na tono ang 忘記 (wàngjì). Kultura: kapag nakatira ka sa bahay ng amo, laging sabihin kung saan ka pupunta at anong oras ka babalik bago lumabas. Sundin ang nakasanayan ng pamilya at magtanong kapag hindi sigurado. May day off sa iyong kontrata; makipag-usap sa amo at ahensya para malinaw ang ayos.',
    examples: `這間是你的房間，你跟阿嬤一起睡。 | Zhè jiān shì nǐ de fángjiān, nǐ gēn ámà yìqǐ shuì. | This is your room; you'll sleep here with Grandma. | Ito ang kuwarto mo; dito ka matutulog kasama si Lola.
太太，我可以出去一下嗎？ | Tàitai, wǒ kěyǐ chūqù yíxià ma? | Ma'am, may I go out for a moment? | Ma'am, puwede po ba akong lumabas sandali?
我會在十點以前回來。 | Wǒ huì zài shí diǎn yǐqián huílái. | I will be back before ten. | Babalik po ako bago mag-alas-diyes.
要出門的話，先跟太太說一聲。 | Yào chūmén de huà, xiān gēn tàitai shuō yì shēng. | If you're going out, let Ma'am know first. | Kung lalabas ka, magpaalam muna kay Ma'am.`,
    vocabulary: `請進 | qǐng jìn | please come in | tuloy po kayo
忘記 | wàngjì | to forget | makalimutan
記住 | jìzhù | to remember | tandaan
出去一下 | chūqù yíxià | to go out for a while | lumabas sandali
出門 | chūmén | to leave the house | umalis ng bahay
確定 | quèdìng | to make sure | siguraduhin
睡著 | shuìzháo | to fall asleep | makatulog
以前 | yǐqián | before | bago
回來 | huílái | to come back | bumalik
交代 | jiāodài | to give instructions | magbilin
習慣 | xíguàn | habit; to get used to | nakasanayan; masanay
家裡 | jiālǐ | at home | sa bahay`,
    dialogue: `A：歡迎，歡迎！請進，鞋子脫門口就好。 | Huānyíng, huānyíng! Qǐng jìn, xiézi tuō ménkǒu jiù hǎo. | Welcome, welcome! Come in, just leave your shoes at the door. | Maligayang pagdating! Tuloy ka, iwan lang ang sapatos sa pintuan.
B：謝謝太太。我的行李要放哪裡？ | Xièxie tàitai. Wǒ de xínglǐ yào fàng nǎlǐ? | Thank you, ma'am. Where should I put my luggage? | Salamat po, ma'am. Saan ko po ilalagay ang bagahe ko?
A：這是你的房間，你跟阿嬤睡這間。行李放櫃子裡。 | Zhè shì nǐ de fángjiān, nǐ gēn ámà shuì zhè jiān. Xínglǐ fàng guìzi lǐ. | This is your room; you will sleep here with Grandma. Put your luggage in the cabinet. | Ito ang kuwarto mo; dito ka matutulog kasama si Lola. Ilagay ang bagahe sa kabinet.
B：好的。阿嬤的藥是幾點吃？ | Hǎo de. Ámà de yào shì jǐ diǎn chī? | OK. What time does Grandma take her medicine? | Sige po. Anong oras po iniinom ni Lola ang gamot niya?
A：早上八點、晚上八點，千萬不要忘記喔。 | Zǎoshang bā diǎn, wǎnshang bā diǎn, qiānwàn búyào wàngjì o. | Eight in the morning and eight at night; whatever you do, don't forget. | Alas-otso ng umaga at alas-otso ng gabi; huwag na huwag mong kalimutan, ha.
B：我記住了。太太，我可以出去一下嗎？我要去匯款。 | Wǒ jìzhù le. Tàitai, wǒ kěyǐ chūqù yíxià ma? Wǒ yào qù huìkuǎn. | I will remember. Ma'am, may I go out for a while? I need to send money home. | Tatandaan ko po. Ma'am, puwede po ba akong lumabas sandali? Magpapadala po ako ng pera.
A：可以。先確定阿嬤睡著了，十點以前回來。 | Kěyǐ. Xiān quèdìng ámà shuìzháo le, shí diǎn yǐqián huílái. | Yes. First make sure Grandma is asleep, and be back before ten. | Puwede. Siguraduhin munang tulog na si Lola, at bumalik bago mag-alas-diyes.
B：好的，我會十點以前回來。 | Hǎo de, wǒ huì shí diǎn yǐqián huílái. | OK, I will be back before ten. | Sige po, babalik ako bago mag-alas-diyes.
A：有什麼不習慣的，跟我說就好，不要客氣。 | Yǒu shénme bù xíguàn de, gēn wǒ shuō jiù hǎo, búyào kèqì. | If anything feels unfamiliar, just tell me; don't be shy. | Kung may hindi ka nakasanayan, sabihin mo lang sa akin; huwag kang mahiya.
B：謝謝太太，您交代的事我都會記住。 | Xièxie tàitai, nín jiāodài de shì wǒ dōu huì jìzhù. | Thank you, ma'am. I will remember everything you tell me. | Salamat po, ma'am. Tatandaan ko po ang lahat ng bilin ninyo.`,
  },
];
