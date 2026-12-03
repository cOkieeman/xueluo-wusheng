"""Build lightweight offline SIL-OFL Noto Serif SC WOFF subsets (400 & 600) for Windows & Android."""
from __future__ import annotations

from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.subset import Subsetter, Options

SRC_FONT = Path(r"C:\Windows\Fonts\NotoSerifSC-VF.ttf")
OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "fonts"


def build_charset() -> str:
    chars: set[str] = set()
    # Printable ASCII
    for cp in range(0x0020, 0x007F):
        chars.add(chr(cp))
    # General punctuation, CJK symbols & punctuation, fullwidth forms
    for start, end in [(0x2000, 0x206F), (0x3000, 0x303F), (0xFF00, 0xFF65)]:
        for cp in range(start, end + 1):
            chars.add(chr(cp))
    # All GB2312 Level-1 Simplified Chinese characters (3,755 most frequent characters)
    for hi in range(0xB0, 0xD8):
        for lo in range(0xA1, 0xFF):
            if hi == 0xD7 and lo > 0xF9:
                continue
            try:
                chars.add(bytes([hi, lo]).decode("gb2312"))
            except UnicodeDecodeError:
                pass
    # Common literary / classical Chinese characters beyond GB2312-L1 (book prose & UI vocabulary)
    extra = (
        "宥翩哀鸿笺骰眸鬓钗簪袄缎衫袖袂檐棂槛扉闩匾龛炕炭盏盅帕袱囊簿牒驿巷坊肆衙嬷丫鬟婢"
        "疹疱疮疫悸眩颤怯惶悚愕怔愣恍惚惘怅凄怆寥萧瑟凛冽砭澈皎皑缟绯绛靛黛苍翠碧玄皂褐赭"
        "琥珀琉璃翡翠玛瑙璎珞铃铛琵琶筝箫笛磬锣梆柝漏烛烬袅缕岚霰雹凌苔藓梅兰竹菊槐榆桑枣柿"
        "橘柚藕笋蒜葱姜椒砚硃砂松柏榻廊阶灶炉茶墨宣卷旧新局支线回溯画卷近况本事顺治早春永定"
        "痘神庙偏院方知林陆陈周赵钱孙李吴郑王冯褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶"
        "姜戚谢邹喻水窦章云苏潘葛范彭郎鲁韦昌马苗凤花俞任袁柳鲍史唐费廉岑薛雷贺倪汤滕殷罗"
        "毕郝安常乐于时傅皮卞齐康伍余元顾孟平黄和穆萧尹姚邵湛汪祁毛禹狄米贝明臧计伏成戴宋"
        "茅庞熊纪舒屈项祝董梁杜阮蓝闵席季麻强贾路娄危江童颜郭梅盛林刁钟徐邱骆高夏蔡田樊胡"
        "凌霍虞万支柯昝管卢莫经房裘缪干解应宗丁宣贲邓郁单杭洪包诸左石崔吉钮龚程嵇邢滑裴陆"
        "荣翁荀羊於惠甄曲家封芮羿储靳汲邴糜松井段富巫乌焦巴弓牧隗山谷车侯宓蓬全郗班仰秋仲"
        "伊宫宁仇栾暴甘钭厉戎祖武符刘景詹束龙叶幸司韶郜黎蓟薄印宿白怀蒲邰从鄂索咸籍赖卓蔺"
        "屠蒙池乔阴鬱胥能苍双闻莘党翟谭贡劳逄姬申扶堵冉宰郦雍郤璩桑桂濮牛寿通边扈燕冀郏浦"
        "尚农温别庄晏柴瞿阎充慕连茹习宦艾鱼容向古易慎戈廖庾终暨居衡步都耿满弘匡国文寇广禄"
        "阙东欧殳沃利蔚越夔隆师巩厍聂晁勾敖融冷訾辛阚那简饶空曾毋沙乜养鞠须丰巢关蒯相查后"
        "荆红游竺权逯盖益桓公乜兀幺厮侬俺咱咋嘛呗嘞呢吧啊呀哇哦唉哼嗯唔咦嘶呸呵嘿嗨哟呦呐"
        "噙啜喃哂哂嗔嗤咧抿蹙瞥睨睥睐瞪瞟瞧瞅瞩瞄眯眨瞬刹顷晌暮宵晨昼午酉戌亥子丑寅卯辰巳"
        "未申庚辛壬癸甲乙丙丁戊己"
    )
    chars.update(extra)
    return "".join(sorted(chars))


def export_weight(weight: int, filename: str, charset: str) -> None:
    font = TTFont(str(SRC_FONT))
    instantiateVariableFont(font, {"wght": weight}, inplace=True)
    opts = Options()
    opts.flavor = "woff"
    opts.layout_features = ["kern", "liga", "vert", "palt"]
    opts.name_IDs = [0, 1, 2, 4, 6, 13, 14]
    opts.desubroutinize = False
    subsetter = Subsetter(options=opts)
    subsetter.populate(text=charset)
    subsetter.subset(font)
    out_path = OUT_DIR / filename
    font.save(str(out_path))
    print(f"  {filename}: {out_path.stat().st_size / 1024:.0f} KB (wght={weight})")


def main() -> None:
    if not SRC_FONT.exists():
        raise FileNotFoundError(f"Missing NotoSerifSC-VF.ttf at {SRC_FONT}")
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    charset = build_charset()
    print(f"Subsetting Noto Serif SC ({len(charset)} chars)...")
    export_weight(400, "xueluo-serif-400.woff", charset)
    export_weight(600, "xueluo-serif-600.woff", charset)
    (OUT_DIR / "LICENSE-OFL.txt").write_text(
        "Bundled subsets derived from Noto Serif SC (© 2017-2023 Adobe / Google).\n"
        "Licensed under the SIL Open Font License, Version 1.1 (http://scripts.sil.org/OFL).\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
