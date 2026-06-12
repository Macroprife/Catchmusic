/**
 * QQ Music API
 * 已验证可用接口（2026年6月）
 */

const axios = require('axios');
const fs = require('fs');
const path = require('path');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const REFERER = 'https://y.qq.com/';

const QUALITY_MAP = {
  m4a:  { prefix: 'C400', suffix: '.m4a',  desc: '标准 m4a' },
  128:  { prefix: 'M500', suffix: '.mp3',  desc: '标准 128kbps' },
  320:  { prefix: 'M800', suffix: '.mp3',  desc: '高品 320kbps' },
  flac: { prefix: 'F000', suffix: '.flac', desc: '无损 FLAC' },
};

// ── 搜索 ──
async function search(keyword, limit = 10) {
  const res = await axios.get('https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg', {
    params: { key: keyword, format: 'json' },
    headers: { 'User-Agent': UA, 'Referer': REFERER },
    timeout: 10000,
  });

  const items = res.data?.data?.song?.itemlist || [];
  return items.slice(0, limit).map((s, i) => ({
    index: i + 1,
    songmid: s.mid,
    songname: s.name,
    singer: s.singer,
  }));
}

// ── 获取下载 URL ──
async function getPlayUrl(songmid, quality = 'm4a') {
  const q = QUALITY_MAP[quality];
  if (!q) throw new Error(`不支持的音质: ${quality}`);

  const filename = `${q.prefix}${songmid}${q.suffix}`;
  const guid = Math.floor(Math.random() * 2147483647).toString();

  const data = JSON.stringify({
    req_0: {
      module: 'vkey.GetVkeyServer',
      method: 'CgiGetVkey',
      param: {
        filename: [filename],
        guid,
        songmid: [songmid],
        songtype: [0],
        uin: '0',
        loginflag: 1,
        platform: '20',
      },
    },
    comm: { uin: 0, format: 'json', ct: 24, cv: 0 },
  });

  const url = `https://u.y.qq.com/cgi-bin/musicu.fcg?-=getplaysongvkey${Date.now()}&g_tk=5381&loginUin=0&hostUin=0&format=json&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0&data=${encodeURIComponent(data)}`;

  const res = await axios.get(url, {
    headers: { 'User-Agent': UA, 'Referer': REFERER },
    timeout: 10000,
  });

  const d = res.data?.req_0?.data;
  if (!d) return null;

  // 优先用 midurlinfo 的 purl（文件名包含目标 songmid）
  const purl = d.midurlinfo?.[0]?.purl;
  if (purl && d.sip?.[0]) {
    // 校验 purl 是否真正指向目标歌曲（防止 testfile 冒充）
    if (purl.includes(songmid)) {
      return d.sip[0] + purl;
    }
    // purl 不含 songmid = 返回的是 testfile，不是目标歌曲
    return null;
  }

  return null;
}

// ── 尝试降级音质 ──
async function getPlayUrlWithFallback(songmid, quality = 'm4a') {
  // 尝试目标音质
  let url = await getPlayUrl(songmid, quality);
  if (url) return { url, quality };

  // 降级顺序
  const fallbackOrder = {
    flac: ['320', 'm4a', '128'],
    320: ['m4a', '128'],
    128: ['m4a'],
    m4a: ['128'],
  };

  const fb = fallbackOrder[quality] || [];
  for (const q of fb) {
    url = await getPlayUrl(songmid, q);
    if (url) return { url, quality: q };
  }

  return null;
}

// ── 下载文件 ──
async function downloadFile(url, filePath) {
  const res = await axios.get(url, {
    responseType: 'arraybuffer',
    headers: { 'User-Agent': UA, 'Referer': REFERER },
    timeout: 60000,
    maxContentLength: 100 * 1024 * 1024,
  });

  if (res.status !== 200) {
    throw new Error(`下载失败: HTTP ${res.status}`);
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, Buffer.from(res.data));
  return Buffer.from(res.data);
}

// ── 下载封面 ──
async function downloadCover(albummid) {
  if (!albummid) return null;
  const url = `https://y.qq.com/music/photo_new/T002R300x300M000${albummid}.jpg`;
  try {
    const res = await axios.get(url, {
      responseType: 'arraybuffer',
      headers: { 'User-Agent': UA },
      timeout: 10000,
    });
    return Buffer.from(res.data);
  } catch {
    return null;
  }
}

module.exports = {
  search,
  getPlayUrl,
  getPlayUrlWithFallback,
  downloadFile,
  downloadCover,
  QUALITY_MAP,
};
