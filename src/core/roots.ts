export interface KeyRoot {
  key: string;
  oneKeyChar: string;
  mnemonic: string;
  shape: string;
  sound: string;
  meaning: string;
  examples: string;
}

/** 嘸蝦米 26 鍵形／音／義字根口訣速查表（純文字 Unicode，零外部圖檔）。 */
export const BOSH_ROOTS: readonly KeyRoot[] = [
  { key: "A", oneKeyChar: "對", mnemonic: "人、工、寸、大、女", shape: "入八人尖", sound: "A", meaning: "對", examples: "對人女大寸" },
  { key: "B", oneKeyChar: "八", mnemonic: "巴、白、比、貝、宀", shape: "卜ㄅ", sound: "八比白貝", meaning: "半", examples: "八白比貝爸" },
  { key: "C", oneKeyChar: "七", mnemonic: "虫、車、臣、長、寸", shape: "匚七亡", sound: "七虫長車", meaning: "草", examples: "七虫車長臣" },
  { key: "D", oneKeyChar: "的", mnemonic: "刀、大、耳、斗、丁", shape: "ㄅ力", sound: "大刀丁的", meaning: "東", examples: "的刀大丁斗" },
  { key: "E", oneKeyChar: "一", mnemonic: "一、工、手、王、干", shape: "一工三王", sound: "一", meaning: "二", examples: "一工王干手" },
  { key: "F", oneKeyChar: "四", mnemonic: "方、夫、父、反、非", shape: "口田四", sound: "方夫父非", meaning: "木", examples: "四方夫非木" },
  { key: "G", oneKeyChar: "機", mnemonic: "弓、干、戈、工、鬼", shape: "尸卩", sound: "弓戈干鬼", meaning: "金", examples: "機弓干戈金" },
  { key: "H", oneKeyChar: "時", mnemonic: "火、戶、黑、禾、ㄏ", shape: "廿艹", sound: "火戶黑禾", meaning: "日", examples: "時火戶禾日" },
  { key: "I", oneKeyChar: "後", mnemonic: "衣、乙、已、巾、竹", shape: "巾丨", sound: "衣已乙", meaning: "後", examples: "後衣巾竹已" },
  { key: "J", oneKeyChar: "十", mnemonic: "十、九、几、斤、金", shape: "十寸土", sound: "九几斤", meaning: "十", examples: "十土寸斤九" },
  { key: "K", oneKeyChar: "九", mnemonic: "口、開、犬、弓、苦", shape: "口", sound: "口九犬", meaning: "可", examples: "九口犬開可" },
  { key: "L", oneKeyChar: "六", mnemonic: "力、立、林、龍、皿", shape: "L力", sound: "六力立龍", meaning: "樂", examples: "六力立龍林" },
  { key: "M", oneKeyChar: "滿", mnemonic: "門、馬、木、目、米", shape: "山ㄇ", sound: "門馬木米", meaning: "滿", examples: "滿門馬米目" },
  { key: "N", oneKeyChar: "南", mnemonic: "女、牛、鳥、乃、魚", shape: "几", sound: "女牛鳥乃", meaning: "南", examples: "南女牛鳥魚" },
  { key: "O", oneKeyChar: "○", mnemonic: "口、日、目、田、四", shape: "口○", sound: "歐", meaning: "圓", examples: "口日目田圓" },
  { key: "P", oneKeyChar: "備", mnemonic: "人、匕、皮、片、平", shape: "亻丿", sound: "皮片平", meaning: "備", examples: "備人皮片平" },
  { key: "Q", oneKeyChar: "高", mnemonic: "七、千、犬、氣、欠", shape: "Q", sound: "千欠氣", meaning: "高", examples: "高千欠氣犬" },
  { key: "R", oneKeyChar: "二", mnemonic: "人、入、日、肉、二", shape: "二", sound: "人入日肉", meaning: "二", examples: "二人入日肉" },
  { key: "S", oneKeyChar: "三", mnemonic: "山、石、水、士、手", shape: "三彡", sound: "山石水士", meaning: "三", examples: "三山石水手" },
  { key: "T", oneKeyChar: "通", mnemonic: "土、田、天、太、手", shape: "T", sound: "土田天太", meaning: "通", examples: "通土田天太" },
  { key: "U", oneKeyChar: "以", mnemonic: "山、心、又、月、雨", shape: "凵U", sound: "又月雨", meaning: "以", examples: "以山心又雨" },
  { key: "V", oneKeyChar: "要", mnemonic: "V、女、文、王、大", shape: "V", sound: "微", meaning: "要", examples: "要女文王大" },
  { key: "W", oneKeyChar: "五", mnemonic: "王、文、水、火、爪", shape: "W", sound: "五王文", meaning: "五", examples: "五王文水火" },
  { key: "X", oneKeyChar: "有", mnemonic: "交、父、文、乂、叉", shape: "ㄨ乂", sound: "叉", meaning: "有", examples: "有交父文叉" },
  { key: "Y", oneKeyChar: "益", mnemonic: "言、羊、月、雨、又", shape: "丫Y", sound: "言羊月雨", meaning: "益", examples: "益言羊月雨" },
  { key: "Z", oneKeyChar: "整", mnemonic: "子、自、字、足、走", shape: "乙Z", sound: "子自字足", meaning: "整", examples: "整子自足走" },
];
