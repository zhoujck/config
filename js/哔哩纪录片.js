// 哔哩纪录片（FongMi + OK影视/TVBox 共用版）：B站纪录片分类、筛选、榜单、详情、搜索、播放。
// 兼容三种加载器（与豆瓣.js 共用版同一套方案）：
//   1. FongMi 影视TV（QuickJS 模组）：import "catvod" 拦截到内置 catvod 库；
//      要求 default 导出为函数且 prototype 继承 Spider → 工厂函数 + 原型链嫁接。
//   2. OK影视 新版（JsSpider）：会把 "__JS_SPIDER__ =" 文本替换成 "export default"，
//      本文件在标记与等号间加了注释使替换不命中，走包装器的 spider.default() 工厂调用。
//   3. OK影视 旧版（SpiderJS）：把 "__JS_SPIDER__" 替换为 "globalThis.<key>"，
//      通过 export default (赋值表达式) 一并完成注册。
// 老接口（home/homeVod/category/detail/search/play）返回 JSON 字符串；
// 新接口（homeContent/.../playerContent）返回对象。网络：优先 this.net.req（FongMi），否则全局 req（OK影视）。
//
// cookie 配置（搜索 / 高画质播放需要）：
//   方式一：站点配置 "ext" 填 cookie 字符串，或 {"cookie": "bili_jct=...; DedeUserID=...; SESSDATA=..."}
//   方式二：把 cookie 粘到下方 DEFAULT_COOKIE 常量
// 可选：同目录放一个名为 catvod 的垫片文件（内容一行）export class Spider {}，
//   新版 OK影视 缺失该文件按空模块处理也能运行，老版本放上更保险，FongMi 不会读取它。

import * as catvod from "catvod";

const Base = catvod && catvod.Spider ? catvod.Spider : class {};

const HOST = "https://api.bilibili.com";

const DEFAULT_COOKIE = "bili_jct=8d857e6102f03611ebc812dd1832c6ed; DedeUserID=701168335; SESSDATA=f0d59c35%2C1770188969%2Cd19d6%2A81CjCR7VuWQpC5Aps2RKhzCed6afXrGsS7ArTXuWKduCIlnjKvs-NFL-AOOhDWA0q3lh4SVmNINmZmVWpjMGVNbFlmS1piODR4WkRyTFBTNUo5Y3E0VExkcFdESm1JSkEyVzJyZzRkQ1RzYzNrcGJ6M0NwNkVmZjJ5UnowZENLY2RFb2RzQ0k0a25BIIEC;";

const UA_PC = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";
const UA_PLAY = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/100.0.4896.127 Safari/537.36";

let COOKIE = DEFAULT_COOKIE;

function baseHeaders() {
    let h = {
        "User-Agent": UA_PC,
        "Referer": "https://www.bilibili.com"
    };
    if (COOKIE) h["Cookie"] = COOKIE;
    return h;
}

function parseExt(extend) {
    let raw = extend;
    if (raw && typeof raw === "object") return raw;
    if (typeof raw !== "string" || !raw.trim()) return {};
    try {
        let jo = JSON.parse(raw);
        if (jo && typeof jo === "object") return jo;
    } catch (e) {}
    return { cookie: raw.trim() };
}

// ---------- 数据组装（新旧接口共用）----------

function getVideos(json) {
    let videos = [];
    if (!json || json["code"] !== 0) return videos;
    let vodList = json.result ? json.result.list : (json.data ? json.data.list : []);
    vodList.forEach(vod => {
        let aid = (vod["season_id"] + "").trim();
        let title = vod["title"].trim();
        let img = vod["cover"].trim();
        let remark = vod.new_ep ? vod["new_ep"]["index_show"] : (vod["index_show"] || "");
        videos.push({
            vod_id: aid,
            vod_name: title,
            vod_pic: img,
            vod_remarks: remark
        });
    });
    return videos;
}

function formatNumber(num) {
    if (Number(num) > 1e8) return (num / 1e8).toFixed(2) + "亿";
    if (Number(num) > 1e4) return (num / 1e4).toFixed(2) + "万";
    return num + "";
}

function buildHome() {
    let filterGroup = [
        { key: "order", name: "排序", value: [
            { n: "播放数量", v: "2" }, { n: "更新时间", v: "0" }, { n: "最高评分", v: "4" },
            { n: "弹幕数量", v: "1" }, { n: "追看人数", v: "3" }, { n: "开播时间", v: "5" }, { n: "上映时间", v: "6" }
        ]},
        { key: "season_status", name: "付费", value: [
            { n: "全部", v: "-1" }, { n: "免费", v: "1" }, { n: "付费", v: "2%2C6" }, { n: "大会员", v: "4%2C6" }
        ]}
    ];
    return {
        class: [
            { type_id: "10033", type_name: "历史" },
            { type_id: "10065", type_name: "人文" },
            { type_id: "10068", type_name: "宇宙" },
            { type_id: "10072", type_name: "自然" },
            { type_id: "10067", type_name: "探险" },
            { type_id: "10071", type_name: "动物" },
            { type_id: "10066", type_name: "科技" },
            { type_id: "10045", type_name: "美食" }
        ],
        filters: {
            "10033": filterGroup,
            "10065": filterGroup,
            "10068": filterGroup,
            "10072": filterGroup,
            "10067": filterGroup,
            "10071": filterGroup,
            "10066": filterGroup,
            "10045": filterGroup
        }
    };
}

async function buildHomeVod(self) {
    let url = HOST + "/pgc/web/rank/list?season_type=3&pagesize=30&page=1&day=3";
    let jo = await request(self, url, baseHeaders());
    return { list: getVideos(jo) };
}

async function buildCategory(self, tid, pg, extend) {
    let p = pg || 1;
    let order = (extend && extend.order) ? extend.order : "2";
    let season_status = (extend && extend.season_status) ? extend.season_status : "1";
    let url = HOST + "/pgc/season/index/result?order=" + order + "&pagesize=20&style_id=" + tid + "&type=1&season_type=3&st=3&page=" + p + "&season_status=" + season_status;
    let jo = await request(self, url, baseHeaders());
    let list = getVideos(jo);
    return {
        list: list,
        page: parseInt(p, 10) || 1,
        pagecount: list.length < 20 ? (parseInt(p, 10) || 1) : (parseInt(p, 10) || 1) + 1
    };
}

async function buildDetail(self, id) {
    let url = HOST + "/pgc/view/web/season?season_id=" + id;
    let jo = (await request(self, url, baseHeaders()))["result"];
    if (!jo) return { list: [] };

    let stat = jo["stat"] || {};
    let status = "弹幕: " + formatNumber(stat["danmakus"]) + "　点赞: " + formatNumber(stat["likes"]) + "　投币: " + formatNumber(stat["coins"]) + "　追番追剧: " + formatNumber(stat["favorites"]);
    let score = jo.hasOwnProperty("rating") ? "评分: " + jo["rating"]["score"] + "　" + jo["subtitle"] : "暂无评分　" + jo["subtitle"];

    let episodes = jo["episodes"] || [];
    let playurls1 = [];
    let playurls2 = [];
    episodes.forEach(ep => {
        let eid = ep["id"];
        let cid = ep["cid"];
        let link = ep["link"];
        let part = ep["title"].replace("#", "-") + " " + ep["long_title"];
        playurls1.push(part + "$" + eid + "_" + cid);
        playurls2.push(part + "$" + link);
    });

    return {
        list: [{
            vod_id: id,
            vod_name: jo["title"],
            vod_pic: jo["cover"],
            type_name: jo["share_sub_title"],
            vod_year: (jo["publish"]["pub_time"] || "").substr(0, 4),
            vod_area: (jo["areas"] && jo["areas"][0]) ? jo["areas"][0]["name"] : "",
            vod_remarks: jo["new_ep"] ? jo["new_ep"]["desc"] : "",
            vod_actor: status,
            vod_director: score,
            vod_content: jo["evaluate"] || "",
            vod_play_from: "B站$$$bilibili",
            vod_play_url: playurls1.join("#") + "$$$" + playurls2.join("#")
        }]
    };
}

async function buildSearch(self, wd, pg) {
    let p = pg || 1;
    let empty = { list: [], page: parseInt(p, 10) || 1, pagecount: 0 };
    let url1 = HOST + "/x/web-interface/search/type?keyword=" + encodeURIComponent(wd) + "&search_type=media_bangumi&page=" + p;
    let url2 = HOST + "/x/web-interface/search/type?keyword=" + encodeURIComponent(wd) + "&search_type=media_ft&page=" + p;

    // 无 cookie 时搜索接口会返回风控页而非 JSON，降级为空列表
    let jo1, jo2;
    try {
        jo1 = await request(self, url1, baseHeaders());
        if (jo1["message"] && jo1["message"] !== "0") return empty;
        jo2 = await request(self, url2, baseHeaders());
    } catch (e) {
        return empty;
    }

    let vodList = [];
    if (jo1.data && jo1.data["numResults"] === 0) {
        vodList = (jo2.data && jo2.data.result) ? jo2.data.result : [];
    } else if (jo2.data && jo2.data["numResults"] === 0) {
        vodList = (jo1.data && jo1.data.result) ? jo1.data.result : [];
    } else {
        let l1 = (jo1.data && jo1.data.result) ? jo1.data.result : [];
        let l2 = (jo2.data && jo2.data.result) ? jo2.data.result : [];
        vodList = l1.concat(l2);
    }

    let videos = [];
    vodList.forEach(vod => {
        let aid = (vod["season_id"] + "").trim();
        let title = vod["title"].trim().replace(/<em class="keyword">/g, "").replace(/<\/em>/g, "");
        let img = vod["cover"].trim();
        let remark = vod["index_show"] || "";
        videos.push({
            vod_id: aid,
            vod_name: title,
            vod_pic: img,
            vod_remarks: remark
        });
    });

    let numPages = (jo1.data && jo1.data["numPages"]) ? jo1.data["numPages"] : 1;
    return { list: videos, page: parseInt(p, 10) || 1, pagecount: numPages };
}

async function buildPlay(self, flag, id) {
    // id 格式: "eid_cid" 或 bilibili 链接
    if (/^http/.test(id)) {
        return {
            parse: 1,
            url: id,
            header: { "User-Agent": "Mozilla/5.0" }
        };
    }

    let ids = id.split("_");
    let url = HOST + "/pgc/player/web/playurl?qn=80&ep_id=" + ids[0] + "&cid=" + ids[1];
    let jRoot = await request(self, url, baseHeaders());

    if (jRoot["message"] !== "success") {
        return { parse: 0, url: "" };
    }

    let ja = jRoot["result"]["durl"] || [];
    let maxSize = -1;
    let position = 0;
    ja.forEach((tmpJo, i) => {
        if (maxSize < Number(tmpJo["size"])) {
            maxSize = Number(tmpJo["size"]);
            position = i;
        }
    });

    let playUrl = ja.length > 0 ? ja[position]["url"] : "";
    let dan = "https://api.bilibili.com/x/v1/dm/list.so?oid=" + ids[1];

    return {
        parse: 0,
        url: playUrl,
        contentType: "video/x-flv",
        format: "video/x-flv",
        header: {
            "Referer": "https://www.bilibili.com",
            "User-Agent": UA_PLAY
        },
        danmaku: dan
    };
}

// ---------- 网络层（FongMi: this.net.req / OK影视: 全局 req）----------

function readJsonBody(resp) {
    let content = resp && resp.content != null ? String(resp.content).trim() : "";
    if (!content || (content.charAt(0) !== "{" && content.charAt(0) !== "[")) {
        throw new Error("not json");
    }
    return JSON.parse(content);
}

async function request(self, url, headers) {
    if (self && self.net && typeof self.net.req === "function") {
        return readJsonBody(await self.net.req(url, { headers: headers }));
    }
    if (typeof req === "function") {
        return readJsonBody(await req(url, { headers: headers }));
    }
    if (typeof http === "function") {
        return readJsonBody(await http(url, { headers: headers, async: false }));
    }
    throw new Error("no network interface");
}

// ---------- 爬虫接口 ----------

const api = {
    init(extend) {
        let ext = parseExt(extend);
        if (ext.cookie) COOKIE = String(ext.cookie).trim();
        else if (ext.Cookie) COOKIE = String(ext.Cookie).trim();
    },

    // 新接口（FongMi 影视TV）：返回对象，由 App 序列化
    homeContent(filter) {
        return buildHome();
    },
    async homeVideoContent() {
        return buildHomeVod(this);
    },
    async categoryContent(tid, pg, filter, extend) {
        return buildCategory(this, tid, pg, normalizeExt(extend));
    },
    async detailContent(ids) {
        let list = [];
        for (let id of (ids || [])) {
            let r = await buildDetail(this, String(id));
            if (r.list && r.list.length) list.push(r.list[0]);
        }
        return { list: list };
    },
    async searchContent(key, quick, pg = "1") {
        return buildSearch(this, key, pg);
    },
    playerContent(flag, id, vipFlags) {
        return buildPlay(this, flag, id);
    },

    // 老接口（OK影视 / TVBox 系）：返回 JSON 字符串
    async home(filter) {
        return JSON.stringify(buildHome());
    },
    async homeVod() {
        return JSON.stringify(await buildHomeVod(this));
    },
    async category(tid, pg, filter, extend) {
        return JSON.stringify(await buildCategory(this, tid, pg, normalizeExt(extend)));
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
