// 哔站教育（FongMi + OK影视/TVBox 共用版）：B站教育/知识内容，学科分类 + 年级/版本筛选，
// 象棋 UP主合集，UGC 合集与系列展开，WBI 签名搜索，播放取 durl 直链 + 弹幕。
// 兼容三种加载器（与豆瓣.js / 哔哩纪录片.js 共用版同一套方案）：
//   1. FongMi 影视TV（QuickJS 模组）：import "catvod" 拦截到内置 catvod 库；
//      要求 default 导出为函数且 prototype 继承 Spider → 工厂函数 + 原型链嫁接。
//   2. OK影视 新版（JsSpider）：会把 "__JS_SPIDER__ =" 文本替换成 "export default"，
//      本文件在标记与等号间加了注释使替换不命中，走包装器的 spider.default() 工厂调用。
//   3. OK影视 旧版（SpiderJS）：把 "__JS_SPIDER__" 替换为 "globalThis.<key>"，
//      通过 export default (赋值表达式) 一并完成注册。
// 老接口（home/homeVod/category/detail/search/play）返回 JSON 字符串；
// 新接口（homeContent/.../playerContent）返回对象。网络：优先 this.net.req（FongMi），否则全局 req（OK影视）。
//
// 相对原版的修正：
//   - md5 由 java.security.MessageDigest（Rhino 专属）改为纯 JS 实现，QuickJS 下 WBI 签名可用；
//   - cookie 不再写死在文件里，改为 ext / DEFAULT_COOKIE 配置。
// cookie 配置（搜索需要）：站点 "ext" 填 {"cookie": "bili_j…=..."} 或纯 cookie 字符串，
//   或粘到下方 DEFAULT_COOKIE 常量。
// 可选：同目录放一个名为 catvod 的垫片文件（内容一行）export class Spider {}。

import * as catvod from "catvod";

const Base = catvod && catvod.Spider ? catvod.Spider : class {};

// ==================== 配置 ====================
const HOST = "https://api.bilibili.com";

const DEFAULT_COOKIE = "bili_jct=8d857e6102f03611ebc812dd1832c6ed; DedeUserID=701168335; SESSDATA=f0d59c35%2C1770188969%2Cd19d6%2A81CjCR7VuWQpC5Aps2RKhzCed6afXrGsS7ArTXuWKduCIlnjKvs-NFL-AOOhDWA0q3lh4SVmNINmZmVWpjMGVNbFlmS1piODR4WkRyTFBTNUo5Y3E0VExkcFdESm1JSkEyVzJyZzRkQ1RzYzNrcGJ6M0NwNkVmZjJ5UnowZENLY2RFb2RzQ0k0a25BIIEC;";

const DEFAULT_GRADE = "5年级";
// 学科默认版本（未手动选择版本时使用，设为 "" 则不带版本搜索）
const DEFAULT_VERSIONS = {
    "语文": "人教版",
    "数学": "苏教版",
    "英语": "译林版",
    "物理": ""
};

let headers = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    "Referer": "https://www.bilibili.com",
    "Cookie": DEFAULT_COOKIE
};
ensureBuvid(); // 加载即补 buvid（部分接口缺失会被风控拦截）

function generateBuvid3() {
    let now = Date.now();
    let rand = Math.random().toString(16).substring(2, 10);
    return now.toString(16) + rand;
}

function generateBuvid4() {
    let now = Date.now();
    let rand = Math.random().toString(16).substring(2, 14);
    return "X" + now.toString(16) + rand;
}

function ensureBuvid() {
    let cookie = headers["Cookie"] || "";
    if (cookie.indexOf("buvid3") < 0) {
        cookie += (cookie ? "; " : "") + "buvid3=" + generateBuvid3();
    }
    if (cookie.indexOf("buvid4") < 0) {
        cookie += "; buvid4=" + generateBuvid4();
    }
    headers["Cookie"] = cookie;
}

function applyExt(value) {
    let ext = value;
    if (ext && typeof ext === "object" && ext.ext != null) ext = ext.ext; // 兼容 cat 风格 cfg.ext
    if (ext && typeof ext === "object") {
        if (ext.cookie) headers["Cookie"] = String(ext.cookie);
        else if (ext.Cookie) headers["Cookie"] = String(ext.Cookie);
    } else if (typeof ext === "string" && ext.trim()) {
        let s = ext.trim();
        try {
            let jo = JSON.parse(s);
            if (jo && typeof jo === "object") {
                if (jo.cookie) headers["Cookie"] = String(jo.cookie);
            } else {
                headers["Cookie"] = s;
            }
        } catch (e) {
            headers["Cookie"] = s;
        }
    }
    ensureBuvid();
}

// ==================== 纯 JS MD5（替代原版 java.security）====================

function md5(str) {
    function add32(a, b) { return (a + b) & 0xFFFFFFFF; }
    function rol(n, c) { return (n << c) | (n >>> (32 - c)); }
    function cmn(q, a, b, x, s, t) { return add32(rol(add32(add32(a, q), add32(x, t)), s), b); }
    function ff(a, b, c, d, x, s, t) { return cmn((b & c) | (~b & d), a, b, x, s, t); }
    function gg(a, b, c, d, x, s, t) { return cmn((b & d) | (c & ~d), a, b, x, s, t); }
    function hh(a, b, c, d, x, s, t) { return cmn(b ^ c ^ d, a, b, x, s, t); }
    function ii(a, b, c, d, x, s, t) { return cmn(c ^ (b | ~d), a, b, x, s, t); }

    let bytes = [];
    for (let i = 0; i < str.length; i++) {
        let c = str.charCodeAt(i);
        if (c < 0x80) bytes.push(c);
        else if (c < 0x800) bytes.push(0xC0 | (c >> 6), 0x80 | (c & 63));
        else if (c < 0xD800 || c >= 0xE000) bytes.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
        else {
            i++;
            let c2 = 0x10000 + (((c & 0x3FF) << 10) | (str.charCodeAt(i) & 0x3FF));
            bytes.push(0xF0 | (c2 >> 18), 0x80 | ((c2 >> 12) & 63), 0x80 | ((c2 >> 6) & 63), 0x80 | (c2 & 63));
        }
    }
    let bitLen = bytes.length * 8;
    bytes.push(0x80);
    while (bytes.length % 64 !== 56) bytes.push(0);
    for (let j = 0; j < 8; j++) bytes.push((bitLen >>> (j * 8)) & 0xFF);

    let a0 = 0x67452301, b0 = 0xEFCDAB89, c0 = 0x98BADCFE, d0 = 0x10325476;
    for (let off = 0; off < bytes.length; off += 64) {
        let x = [];
        for (let k = 0; k < 16; k++) {
            let o = off + k * 4;
            x[k] = (bytes[o]) | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24);
        }
        let A = a0, B = b0, C = c0, D = d0;

        A = ff(A, B, C, D, x[0], 7, 0xd76aa478); D = ff(D, A, B, C, x[1], 12, 0xe8c7b756);
        C = ff(C, D, A, B, x[2], 17, 0x242070db); B = ff(B, C, D, A, x[3], 22, 0xc1bdceee);
        A = ff(A, B, C, D, x[4], 7, 0xf57c0faf); D = ff(D, A, B, C, x[5], 12, 0x4787c62a);
        C = ff(C, D, A, B, x[6], 17, 0xa8304613); B = ff(B, C, D, A, x[7], 22, 0xfd469501);
        A = ff(A, B, C, D, x[8], 7, 0x698098d8); D = ff(D, A, B, C, x[9], 12, 0x8b44f7af);
        C = ff(C, D, A, B, x[10], 17, 0xffff5bb1); B = ff(B, C, D, A, x[11], 22, 0x895cd7be);
        A = ff(A, B, C, D, x[12], 7, 0x6b901122); D = ff(D, A, B, C, x[13], 12, 0xfd987193);
        C = ff(C, D, A, B, x[14], 17, 0xa679438e); B = ff(B, C, D, A, x[15], 22, 0x49b40821);

        A = gg(A, B, C, D, x[1], 5, 0xf61e2562); D = gg(D, A, B, C, x[6], 9, 0xc040b340);
        C = gg(C, D, A, B, x[11], 14, 0x265e5a51); B = gg(B, C, D, A, x[0], 20, 0xe9b6c7aa);
        A = gg(A, B, C, D, x[5], 5, 0xd62f105d); D = gg(D, A, B, C, x[10], 9, 0x02441453);
        C = gg(C, D, A, B, x[15], 14, 0xd8a1e681); B = gg(B, C, D, A, x[4], 20, 0xe7d3fbc8);
        A = gg(A, B, C, D, x[9], 5, 0x21e1cde6); D = gg(D, A, B, C, x[14], 9, 0xc33707d6);
        C = gg(C, D, A, B, x[3], 14, 0xf4d50d87); B = gg(B, C, D, A, x[8], 20, 0x455a14ed);
        A = gg(A, B, C, D, x[13], 5, 0xa9e3e905); D = gg(D, A, B, C, x[2], 9, 0xfcefa3f8);
        C = gg(C, D, A, B, x[7], 14, 0x676f02d9); B = gg(B, C, D, A, x[12], 20, 0x8d2a4c8a);

        A = hh(A, B, C, D, x[5], 4, 0xfffa3942); D = hh(D, A, B, C, x[8], 11, 0x8771f681);
        C = hh(C, D, A, B, x[11], 16, 0x6d9d6122); B = hh(B, C, D, A, x[14], 23, 0xfde5380c);
        A = hh(A, B, C, D, x[1], 4, 0xa4beea44); D = hh(D, A, B, C, x[4], 11, 0x4bdecfa9);
        C = hh(C, D, A, B, x[7], 16, 0xf6bb4b60); B = hh(B, C, D, A, x[10], 23, 0xbebfbc70);
        A = hh(A, B, C, D, x[13], 4, 0x289b7ec6); D = hh(D, A, B, C, x[0], 11, 0xeaa127fa);
        C = hh(C, D, A, B, x[3], 16, 0xd4ef3085); B = hh(B, C, D, A, x[6], 23, 0x04881d05);
        A = hh(A, B, C, D, x[9], 4, 0xd9d4d039); D = hh(D, A, B, C, x[12], 11, 0xe6db99e5);
        C = hh(C, D, A, B, x[15], 16, 0x1fa27cf8); B = hh(B, C, D, A, x[2], 23, 0xc4ac5665);

        A = ii(A, B, C, D, x[0], 6, 0xf4292244); D = ii(D, A, B, C, x[7], 10, 0x432aff97);
        C = ii(C, D, A, B, x[14], 15, 0xab9423a7); B = ii(B, C, D, A, x[5], 21, 0xfc93a039);
        A = ii(A, B, C, D, x[12], 6, 0x655b59c3); D = ii(D, A, B, C, x[3], 10, 0x8f0ccc92);
        C = ii(C, D, A, B, x[10], 15, 0xffeff47d); B = ii(B, C, D, A, x[1], 21, 0x85845dd1);
        A = ii(A, B, C, D, x[8], 6, 0x6fa87e4f); D = ii(D, A, B, C, x[15], 10, 0xfe2ce6e0);
        C = ii(C, D, A, B, x[6], 15, 0xa3014314); B = ii(B, C, D, A, x[13], 21, 0x4e0811a1);
        A = ii(A, B, C, D, x[4], 6, 0xf7537e82); D = ii(D, A, B, C, x[11], 10, 0xbd3af235);
        C = ii(C, D, A, B, x[2], 15, 0x2ad7d2bb); B = ii(B, C, D, A, x[9], 21, 0xeb86d391);

        a0 = add32(a0, A); b0 = add32(b0, B); c0 = add32(c0, C); d0 = add32(d0, D);
    }
    function hex(x) {
        let s = "";
        for (let i = 0; i < 4; i++) s += ("0" + ((x >>> (i * 8)) & 0xFF).toString(16)).slice(-2);
        return s;
    }
    return hex(a0) + hex(b0) + hex(c0) + hex(d0);
}

// ==================== WBI 签名 ====================
const MIXIN_KEY_ENC_TAB = [
    46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
    27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 17, 6, 28,
];

function getMixinKey(raw) {
    return MIXIN_KEY_ENC_TAB.map(function (n) { return raw[n]; }).join("").substring(0, 32);
}

let _wbiKeysCache = null;

function initSearchHeaders() {
    let cookie = headers["Cookie"] || "";
    if (cookie.indexOf("buvid3") < 0) {
        cookie += (cookie ? "; " : "") + "buvid3=" + generateBuvid3();
    }
    if (cookie.indexOf("buvid4") < 0) {
        cookie += "; buvid4=" + generateBuvid4();
    }
    return {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Referer": "https://search.bilibili.com/all?keyword=1",
        "Origin": "https://search.bilibili.com",
        "Cookie": cookie
    };
}

async function getWbiKeys(self) {
    if (_wbiKeysCache) return _wbiKeysCache;
    try {
        let searchHeaders = initSearchHeaders();
        let data = await request(self, HOST + "/x/web-interface/nav", searchHeaders);
        let wbi_img = (data.data && data.data.wbi_img) || {};
        let imgKey = ((wbi_img.img_url || "").split("/").pop().split(".")[0]) || "";
        let subKey = ((wbi_img.sub_url || "").split("/").pop().split(".")[0]) || "";
        _wbiKeysCache = { imgKey: imgKey, subKey: subKey };
        return _wbiKeysCache;
    } catch (e) {
        return { imgKey: "", subKey: "" };
    }
}

async function signWbiParams(self, params) {
    let keys = await getWbiKeys(self);
    let mixinKey = getMixinKey(keys.imgKey + keys.subKey);
    let wts = Math.floor(Date.now() / 1000);

    let sortedKeys = Object.keys(params).sort();
    let sortedParams = {};
    for (let i = 0; i < sortedKeys.length; i++) {
        let k = sortedKeys[i];
        if (params[k] !== undefined && params[k] !== null) {
            sortedParams[k] = params[k];
        }
    }
    sortedParams.wts = wts;

    let queryParts = [];
    let paramKeys = Object.keys(sortedParams);
    for (let j = 0; j < paramKeys.length; j++) {
        let pk = paramKeys[j];
        queryParts.push(encodeURIComponent(pk) + "=" + encodeURIComponent(sortedParams[pk]));
    }
    let query = queryParts.join("&");
    let w_rid = md5(query + mixinKey);

    sortedParams.w_rid = w_rid;
    return sortedParams;
}

// ==================== 教育分类（学科 + 年级筛选）====================
const CLASSES = [
    { "type_id": "语文", "type_name": "语文" },
    { "type_id": "数学", "type_name": "数学" },
    { "type_id": "英语", "type_name": "英语" },
    { "type_id": "物理", "type_name": "物理" },
    { "type_id": "化学", "type_name": "化学" },
    { "type_id": "生物", "type_name": "生物" },
    { "type_id": "历史", "type_name": "历史" },
    { "type_id": "地理", "type_name": "地理" },
    { "type_id": "思想政治", "type_name": "政治" },
    { "type_id": "信息技术", "type_name": "信息技术" },
    { "type_id": "奥数", "type_name": "奥数" },
    { "type_id": "奥物", "type_name": "奥物" },
    { "type_id": "奥化", "type_name": "奥化" },
    { "type_id": "象棋", "type_name": "象棋" }
];

const GRADE_VALUES = [
    { "n": "全部", "v": "" },
    { "n": "1年级", "v": "1年级" },
    { "n": "2年级", "v": "2年级" },
    { "n": "3年级", "v": "3年级" },
    { "n": "4年级", "v": "4年级" },
    { "n": "5年级", "v": "5年级" },
    { "n": "6年级", "v": "6年级" },
    { "n": "初一", "v": "7年级" },
    { "n": "初二", "v": "8年级" },
    { "n": "初三", "v": "9年级" },
    { "n": "高一", "v": "高一" },
    { "n": "高二", "v": "高二" },
    { "n": "高三", "v": "高三" }
];

// ==================== 学科版本配置 ====================
const SUBJECT_VERSIONS = {
    "语文": [
        { "n": "全部", "v": "" },
        { "n": "人教版", "v": "人教版" },
        { "n": "苏教版", "v": "苏教版" },
        { "n": "北师大版", "v": "北师大版" },
        { "n": "部编版", "v": "部编版" }
    ],
    "数学": [
        { "n": "全部", "v": "" },
        { "n": "人教版", "v": "人教版" },
        { "n": "苏教版", "v": "苏教版" },
        { "n": "北师大版", "v": "北师大版" }
    ],
    "英语": [
        { "n": "全部", "v": "" },
        { "n": "译林版", "v": "译林版" },
        { "n": "人教版", "v": "人教版" },
        { "n": "外研版", "v": "外研版" }
    ]
};

const FILTERS = {};
const NO_GRADE = { "象棋": true };
for (let ci = 0; ci < CLASSES.length; ci++) {
    let subjectId = CLASSES[ci].type_id;
    if (!NO_GRADE[subjectId]) {
        let filterItems = [
            { "key": "grade", "name": "年级", "value": GRADE_VALUES }
        ];
        // 为配置了版本的学科添加版本筛选项
        if (SUBJECT_VERSIONS[subjectId]) {
            filterItems.push({ "key": "version", "name": "版本", "value": SUBJECT_VERSIONS[subjectId] });
        }
        FILTERS[subjectId] = filterItems;
    }
}

// 象棋的筛选项为 mid（UP主ID），"mid_xxx" 格式标识合集模式，category 会识别
FILTERS["象棋"] = [
    { "key": "grade", "name": "UP主", "value": [
        { "n": "全部", "v": "" },
        { "n": "板牙象棋", "v": "mid_3493124475193909" },
        { "n": "四郎讲棋", "v": "mid_291377718" }
    ]}
];

// ==================== 工具函数 ====================
function fixCover(url) {
    if (!url) return "";
    if (url.indexOf("//") === 0) return "https:" + url;
    return url;
}

function formatDuration(duration) {
    if (!duration || typeof duration !== "string") return "00:00";
    let parts = duration.split(":");
    return parts.length === 2 ? duration : "00:00";
}

function stripTag(title) {
    return String(title || "").replace(/<[^>]*>/g, "");
}

// ==================== 网络层（FongMi: this.net.req / OK影视: 全局 req）==========

function readJsonBody(resp) {
    let content = resp && resp.content != null ? String(resp.content).trim() : "";
    if (!content || (content.charAt(0) !== "{" && content.charAt(0) !== "[")) {
        throw new Error("not json");
    }
    return JSON.parse(content);
}

async function request(self, url, hdr) {
    if (self && self.net && typeof self.net.req === "function") {
        return readJsonBody(await self.net.req(url, { headers: hdr }));
    }
    if (typeof req === "function") {
        return readJsonBody(await req(url, { headers: hdr }));
    }
    if (typeof http === "function") {
        return readJsonBody(await http(url, { headers: hdr, async: false }));
    }
    throw new Error("no network interface");
}

// ==================== 数据组装（新旧接口共用）====================

async function searchVideos(self, keyword, pg) {
    let p = pg || 1;
    let rawParams = { search_type: "video", keyword: keyword, page: p };
    let signedParams = await signWbiParams(self, rawParams);

    let searchHeaders = initSearchHeaders();
    let url = HOST + "/x/web-interface/search/type";
    let queryParts = [];
    let keys = Object.keys(signedParams);
    for (let i = 0; i < keys.length; i++) {
        queryParts.push(encodeURIComponent(keys[i]) + "=" + encodeURIComponent(signedParams[keys[i]]));
    }
    url += "?" + queryParts.join("&");

    let jo = await request(self, url, searchHeaders);

    if (jo.code !== 0) return { list: [], page: p, pagecount: 0, total: 0 };

    let result = (jo.data && jo.data.result) ? jo.data.result : [];
    let videos = [];
    for (let j = 0; j < result.length; j++) {
        let item = result[j];
        if (item.type !== "video") continue;
        videos.push({
            vod_id: String(item.aid || ""),
            vod_name: stripTag(item.title),
            vod_pic: fixCover(item.pic),
            vod_remarks: formatDuration(item.duration)
        });
    }

    return {
        list: videos,
        page: p,
        pagecount: (jo.data && jo.data.numPages) ? jo.data.numPages : 1,
        total: (jo.data && jo.data.numResults) ? jo.data.numResults : videos.length
    };
}

// 获取指定UP主的所有合集（seasons）和系列（series）
async function searchCollections(self, mid, pg) {
    let p = pg || 1;
    let searchHeaders = initSearchHeaders();

    // seasons_series_list 不需要WBI签名，直接请求
    let url = HOST + "/x/polymer/web-space/seasons_series_list?mid=" + mid + "&page_num=" + p + "&page_size=20";
    let jo = await request(self, url, searchHeaders);

    if (jo.code !== 0 || !jo.data) return { list: [], page: p, pagecount: 0, total: 0 };

    let items = [];
    let seasonsList = (jo.data.items_lists && jo.data.items_lists.seasons_list) || [];
    let seriesList = (jo.data.items_lists && jo.data.items_lists.series_list) || [];

    // 合集（seasons）— 优先展示，vod_id 用第一个视频的 aid，detail() 通过 ugc_season 展开
    for (let s = 0; s < seasonsList.length; s++) {
        let season = seasonsList[s];
        let meta = season.meta || {};
        let recentAids = season.recent_aids || [];
        let firstAid = recentAids.length > 0 ? String(recentAids[0]) : "";
        items.push({
            vod_id: firstAid,
            vod_name: stripTag(meta.name),
            vod_pic: fixCover(meta.cover),
            vod_remarks: (meta.total || 0) + "集"
        });
    }

    // 系列（series）— "series_{series_id}_{mid}" 标记，detail() 会识别并调用系列API
    for (let sr = 0; sr < seriesList.length; sr++) {
        let series = seriesList[sr];
        let seriesMeta = series.meta || {};
        items.push({
            vod_id: "series_" + seriesMeta.series_id + "_" + mid,
            vod_name: stripTag(seriesMeta.name),
            vod_pic: fixCover(seriesMeta.cover),
            vod_remarks: (seriesMeta.total || 0) + "集"
        });
    }

    let totalSeasons = (jo.data.items_lists && jo.data.items_lists.seasons_lists_total) || 0;
    let totalSeries = (jo.data.items_lists && jo.data.items_lists.series_list_total) || 0;
    let total = totalSeasons + totalSeries;

    return {
        list: items,
        page: p,
        pagecount: Math.ceil(total / 20) || 1,
        total: total
    };
}

// 获取系列的完整视频列表（aid 列表，播放时按需取 cid）
async function getSeriesEpisodes(self, seriesId, mid) {
    let searchHeaders = initSearchHeaders();
    let allAids = [];
    let pageNum = 1;
    let pageSize = 20;

    while (true) {
        let url = HOST + "/x/series/archives?mid=" + mid + "&series_id=" + seriesId + "&only_normal=true&sort=asc&pn=" + pageNum + "&ps=" + pageSize;
        let jo = await request(self, url, searchHeaders);

        if (jo.code !== 0 || !jo.data || !jo.data.archives) break;

        let archives = jo.data.archives;
        for (let i = 0; i < archives.length; i++) {
            allAids.push({
                aid: String(archives[i].aid || ""),
                title: String(archives[i].title || ""),
                pic: fixCover(archives[i].pic)
            });
        }

        if (archives.length < pageSize) break;
        pageNum++;
        if (pageNum > 50) break;
    }

    let allEpisodes = [];
    for (let j = 0; j < allAids.length; j++) {
        allEpisodes.push({
            aid: allAids[j].aid,
            cid: "",
            title: allAids[j].title || "",
            pic: allAids[j].pic || ""
        });
    }
    return allEpisodes;
}

function buildHome(self) {
    return searchVideos(self, "教育 精品课程", 1).then(function (result) {
        return {
            "class": CLASSES,
            "filters": FILTERS,
            "list": result.list
        };
    });
}

function buildHomeVod(self) {
    return searchVideos(self, "教育 精品课程", 1).then(function (result) {
        return { list: result.list };
    });
}

async function buildCategory(self, tid, pg, filter, extend) {
    let grade = (extend && extend.grade) ? extend.grade : "";
    let version = (extend && extend.version) ? extend.version : "";
    let keyword;

    if (NO_GRADE[tid]) {
        // 象棋分类：未选UP主时默认展示板牙象棋的合集
        if (!grade) grade = "mid_3493124475193909";
        if (grade.indexOf("mid_") === 0) {
            let mid = grade.replace("mid_", "");
            let result = await searchCollections(self, mid, pg);
            return {
                "list": result.list,
                "page": result.page,
                "pagecount": result.pagecount,
                "total": result.total
            };
        }
        keyword = grade || tid;
    } else {
        // 拼接搜索关键词：年级 + 版本 + 学科
        let parts = [];
        if (grade && grade !== DEFAULT_GRADE) {
            parts.push(grade);
        } else {
            parts.push(DEFAULT_GRADE);
        }
        // 优先用手动选择的版本，否则用该学科的默认版本
        let ver = version || (DEFAULT_VERSIONS[tid] || "");
        if (ver) {
            parts.push(ver);
        }
        parts.push(tid);
        keyword = parts.join("");
    }

    let result = await searchVideos(self, keyword, pg);
    return {
        "list": result.list,
        "page": result.page,
        "pagecount": result.pagecount,
        "total": result.total
    };
}

// detail：支持系列(series)、UGC 合集(ugc_season)、普通多分P视频
async function buildDetail(self, id) {
    // 系列(series) 标记格式
    if (id.indexOf("series_") === 0) {
        let parts = id.split("_");
        if (parts.length >= 3) {
            let seriesId = parts[1];
            let mid = parts[2];
            let episodes = await getSeriesEpisodes(self, seriesId, mid);

            if (episodes.length > 0) {
                let seriesPlayurls = [];
                for (let si = 0; si < episodes.length; si++) {
                    let sep = episodes[si];
                    let sepTitle = sep.title || ("第" + (si + 1) + "集");
                    seriesPlayurls.push(sepTitle + "$" + sep.aid);
                }

                let firstName = episodes[0].title || "";
                let firstPic = episodes[0].pic || "";

                return {
                    list: [{
                        vod_id: id,
                        vod_name: firstName,
                        vod_pic: fixCover(firstPic),
                        type_name: "教育",
                        vod_year: "",
                        vod_area: "",
                        vod_remarks: seriesPlayurls.length + "集",
                        vod_actor: "",
                        vod_director: "",
                        vod_content: "",
                        vod_play_from: "B站",
                        vod_play_url: seriesPlayurls.join("#")
                    }]
                };
            }
        }
    }

    // 单视频（同时也是合集回退）
    let vJo = await request(self, HOST + "/x/web-interface/view?aid=" + id, headers);
    if (vJo.code !== 0 || !vJo.data) return { list: [] };

    let video = vJo.data;

    // 检查是否属于合集（ugc_season 包含合集内所有视频）
    let ugcSeason = video.ugc_season;
    if (ugcSeason && ugcSeason.sections && ugcSeason.sections.length > 0) {
        let episodes = ugcSeason.sections[0].episodes || [];
        if (episodes.length > 1) {
            let colPlayurls = [];
            for (let ci = 0; ci < episodes.length; ci++) {
                let ep = episodes[ci];
                let epTitle = ep.title || ("第" + (ci + 1) + "集");
                let arc = ep.arc || {};
                let page = ep.page || {};
                let epAid = ep.aid || arc.aid || "";
                let epCid = ep.cid || arc.cid || page.cid || epAid;
                if (epAid && epCid) {
                    colPlayurls.push(epTitle + "$" + epAid + "_" + epCid);
                }
            }
            if (colPlayurls.length > 0) {
                return {
                    list: [{
                        vod_id: id,
                        vod_name: ugcSeason.title || video.title,
                        vod_pic: fixCover(ugcSeason.cover || video.pic),
                        type_name: "教育",
                        vod_year: "",
                        vod_area: "",
                        vod_remarks: colPlayurls.length + "集",
                        vod_actor: "播放: " + (video.stat ? video.stat.view : 0) + "　弹幕: " + (video.stat ? video.stat.danmaku : 0),
                        vod_director: "点赞: " + (video.stat ? video.stat.like : 0),
                        vod_content: String(video.desc || ""),
                        vod_play_from: "B站",
                        vod_play_url: colPlayurls.join("#")
                    }]
                };
            }
        }
    }

    // 普通多分P视频
    let pages = video.pages || [];
    let vPlayurls = [];
    for (let p = 0; p < pages.length; p++) {
        let pg = pages[p];
        let vPart = pg.part || ("第" + (p + 1) + "集");
        vPlayurls.push(vPart + "$" + id + "_" + pg.cid);
    }

    return {
        list: [{
            vod_id: id,
            vod_name: stripTag(video.title),
            vod_pic: fixCover(video.pic),
            type_name: "教育",
            vod_year: "",
            vod_area: "",
            vod_remarks: (video.owner ? video.owner.name : ""),
            vod_actor: "播放: " + (video.stat ? video.stat.view : 0) + "　弹幕: " + (video.stat ? video.stat.danmaku : 0),
            vod_director: "点赞: " + (video.stat ? video.stat.like : 0) + "　投币: " + (video.stat ? video.stat.coin : 0) + "　收藏: " + (video.stat ? video.stat.favorite : 0),
            vod_content: String(video.desc || ""),
            vod_play_from: "B站",
            vod_play_url: vPlayurls.join("#")
        }]
    };
}

async function buildSearch(self, wd, pg) {
    let keyword = wd || "";
    if (!keyword) return { list: [], page: pg || 1, pagecount: 0, total: 0 };
    return searchVideos(self, keyword, pg);
}

async function buildPlay(self, flag, id) {
    let ids = id.split("_");
    let avid, cid;

    if (ids.length >= 2) {
        // 格式: aid_cid
        avid = ids[0];
        cid = ids[1];
    } else {
        // 格式: 只有 aid（系列视频按需获取 cid）
        avid = id;
        try {
            let pJo = await request(self, HOST + "/x/player/pagelist?aid=" + avid, headers);
            if (pJo.code === 0 && pJo.data && pJo.data.length > 0) {
                cid = String(pJo.data[0].cid);
            } else {
                return { parse: 0, url: "", header: {} };
            }
        } catch (e) {
            return { parse: 0, url: "", header: {} };
        }
    }

    let playHeaders = {
        "Referer": "https://www.bilibili.com/video/av" + avid,
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Cookie": headers["Cookie"]
    };

    let url = HOST + "/x/player/playurl?avid=" + avid + "&cid=" + cid + "&qn=80&fnval=1&fourk=1";
    let jRoot = await request(self, url, playHeaders);

    if (jRoot.code !== 0 || !jRoot.data) {
        return { parse: 0, url: "", header: {} };
    }

    let playUrl = "";
    if (jRoot.data.durl && jRoot.data.durl.length > 0) {
        let maxSize = -1;
        let position = 0;
        for (let i = 0; i < jRoot.data.durl.length; i++) {
            if (maxSize < Number(jRoot.data.durl[i].size)) {
                maxSize = Number(jRoot.data.durl[i].size);
                position = i;
            }
        }
        playUrl = jRoot.data.durl[position].url;
    }

    let dan = "https://api.bilibili.com/x/v1/dm/list.so?oid=" + cid;

    return {
        parse: 0,
        url: playUrl,
        contentType: "video/x-flv",
        format: "video/x-flv",
        header: {
            "Referer": "https://www.bilibili.com",
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/100.0.4896.127 Safari/537.36"
        },
        danmaku: dan
    };
}

// ==================== 爬虫接口 ====================

const api = {
    init(extend) {
        applyExt(extend);
    },

    // 新接口（FongMi 影视TV）：返回对象，由 App 序列化
    homeContent(filter) {
        return buildHome(this);
    },
    homeVideoContent() {
        return buildHomeVod(this);
    },
    categoryContent(tid, pg, filter, extend) {
        return buildCategory(this, tid, pg, filter, normalizeExt(extend));
    },
    async detailContent(ids) {
        let list = [];
        for (let id of (ids || [])) {
            let r = await buildDetail(this, String(id));
            if (r.list && r.list.length) list.push(r.list[0]);
        }
        return { list: list };
    },
    searchContent(key, quick, pg = "1") {
        return buildSearch(this, key, pg);
    },
    playerContent(flag, id, vipFlags) {
        return buildPlay(this, flag, id);
    },

    // 老接口（OK影视 / TVBox 系）：返回 JSON 字符串
    async home(filter) {
        return JSON.stringify(await buildHome(this));
    },
    async homeVod() {
        return JSON.stringify(await buildHomeVod(this));
    },
    async category(tid, pg, filter, extend) {
        return JSON.stringify(await buildCategory(this, tid, pg, filter, normalizeExt(extend)));
    },
    async detail(id) {
        return JSON.stringify(await buildDetail(this, id));
    },
    async search(wd, quick, pg = "1") {
        return JSON.stringify(await buildSearch(this, wd, pg));
    },
    async play(flag, id, flags) {
        return JSON.stringify(await buildPlay(this, flag, id));
    }
};

function normalizeExt(extend) {
    if (!extend) return {};
    if (typeof extend === "string") {
        try { return JSON.parse(extend) || {}; } catch (e) { return {}; }
    }
    return extend;
}

// 工厂函数：FongMi 包装器无 new 调用 spider.default() / new createApi() 均返回爬虫实例。
function createApi() {
    return Object.assign(new Base(), api);
}

// FongMi 硬校验：default.prototype instanceof Spider → 嫁接原型链。
createApi.prototype = Object.create(Base.prototype);

// OK影视 旧版加载器直接在导出函数上调用老接口，静态挂一份。
Object.assign(createApi, api);

// OK影视 旧版把 __JS_SPIDER__ 替换为 globalThis.<key> 完成注册；
// 预先声明同名全局（字符串拆开写避免被文本替换误伤），使赋值在严格模式下合法。
globalThis["__JS_" + "SPIDER__"] = null;
export default (__JS_SPIDER__ /*compat*/= createApi);
