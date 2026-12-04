/* ============================================================================
 * BAILAN TOOLS — QR Code 編碼器（零依賴，純前端）
 * 支援：Byte 模式（UTF-8）、版本 1~20、ECL L/M/Q/H、8 種掩碼自動選擇
 * 對外介面：window.BAILAN_QR.encode(text) -> number[][] | null
 * ========================================================================== */
(function (global) {
  'use strict';

  /* ---------- 常數表 ---------- */

  // 每種版本 × ECL 的總碼字數
  var TOTAL_CW = [
    26, 44, 70, 100, 134, 172, 196, 242, 292, 346,
    404, 466, 532, 581, 655, 733, 815, 901, 991, 1085
  ];

  // byte 模式的資料碼字數：[L, M, Q, H]
  var DATA_CW = [
    [19, 16, 13, 9], [34, 28, 22, 16], [55, 44, 34, 26], [80, 64, 48, 36],
    [108, 86, 62, 46], [136, 108, 76, 60], [156, 124, 88, 66], [194, 154, 110, 86],
    [232, 182, 132, 100], [274, 216, 154, 122], [324, 254, 180, 140],
    [370, 290, 206, 158], [428, 334, 244, 180], [461, 365, 261, 197],
    [523, 415, 295, 223], [589, 453, 325, 253], [647, 507, 367, 283],
    [721, 563, 397, 313], [795, 627, 445, 341], [861, 669, 485, 385]
  ];

  // [ecPerBlock, [blocksGroup1, dataCwGroup1], [blocksGroup2, dataCwGroup2]]
  var RS_BLOCK = [
    { L: [7, [1, 19]], M: [10, [1, 16]], Q: [13, [1, 13]], H: [17, [1, 9]] },
    { L: [10, [1, 34]], M: [16, [1, 28]], Q: [22, [1, 22]], H: [28, [1, 16]] },
    { L: [15, [1, 55]], M: [26, [1, 44]], Q: [18, [2, 17]], H: [22, [2, 13]] },
    { L: [20, [1, 80]], M: [18, [2, 32]], Q: [26, [2, 24]], H: [16, [4, 9]] },
    { L: [26, [1, 108]], M: [24, [2, 43]], Q: [18, [2, 15], [2, 16]], H: [22, [2, 11], [2, 12]] },
    { L: [18, [2, 68]], M: [16, [4, 27]], Q: [24, [4, 19]], H: [28, [4, 15]] },
    { L: [20, [2, 78]], M: [18, [4, 31]], Q: [18, [2, 14], [4, 15]], H: [26, [4, 13], [1, 14]] },
    { L: [24, [2, 97]], M: [22, [2, 38], [2, 39]], Q: [22, [4, 18], [2, 19]], H: [26, [4, 14], [2, 15]] },
    { L: [30, [2, 116]], M: [22, [3, 36], [2, 37]], Q: [20, [4, 16], [4, 17]], H: [24, [4, 12], [4, 13]] },
    { L: [18, [2, 68], [2, 69]], M: [26, [4, 43], [1, 44]], Q: [24, [6, 19], [2, 20]], H: [28, [6, 15], [2, 16]] },
    { L: [20, [4, 81]], M: [30, [1, 50], [4, 51]], Q: [28, [4, 22], [4, 23]], H: [24, [3, 12], [8, 13]] },
    { L: [24, [2, 92], [2, 93]], M: [22, [6, 36], [2, 37]], Q: [26, [4, 20], [6, 21]], H: [28, [7, 14], [4, 15]] },
    { L: [26, [4, 107]], M: [22, [8, 37], [1, 38]], Q: [24, [8, 20], [4, 21]], H: [22, [12, 11], [4, 12]] },
    { L: [30, [3, 115], [1, 116]], M: [24, [4, 40], [5, 41]], Q: [20, [11, 16], [5, 17]], H: [24, [11, 12], [5, 13]] },
    { L: [22, [5, 87], [1, 88]], M: [24, [5, 41], [5, 42]], Q: [30, [5, 24], [7, 25]], H: [24, [11, 12], [7, 13]] },
    { L: [24, [5, 98], [1, 99]], M: [28, [7, 45], [3, 46]], Q: [24, [15, 19], [2, 20]], H: [30, [3, 15], [13, 16]] },
    { L: [28, [1, 107], [5, 108]], M: [28, [10, 46], [1, 47]], Q: [28, [1, 22], [15, 23]], H: [28, [2, 14], [17, 15]] },
    { L: [30, [5, 120], [1, 121]], M: [26, [9, 43], [4, 44]], Q: [28, [17, 22], [1, 23]], H: [28, [2, 14], [19, 15]] },
    { L: [28, [3, 113], [4, 114]], M: [26, [3, 44], [11, 45]], Q: [26, [17, 21], [4, 22]], H: [26, [9, 13], [16, 14]] },
    { L: [28, [3, 107], [5, 108]], M: [26, [3, 41], [13, 42]], Q: [30, [15, 24], [5, 25]], H: [28, [15, 15], [10, 16]] }
  ];

  // 對齊圖案中心座標（ISO/IEC 18004 附錄 E；索引 0 = 版本 1）
  var ALIGN = [
    [],
    [6, 18], [6, 22], [6, 26], [6, 30], [6, 34],
    [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50],
    [6, 30, 54], [6, 32, 58], [6, 34, 62],
    [6, 26, 46, 66], [6, 26, 48, 70], [6, 26, 50, 74],
    [6, 30, 54, 78], [6, 30, 56, 82], [6, 30, 58, 86],
    [6, 34, 62, 90]
  ];

  var ECL_BITS = { L: 1, M: 0, Q: 3, H: 2 };
  var ECL_INDEX = { L: 0, M: 1, Q: 2, H: 3 };
  var ECL_ORDER = ['H', 'Q', 'M', 'L'];   // 優先選最強糾錯

  /* ---------- GF(256) 與 Reed-Solomon ---------- */

  var GF_EXP = new Array(512);
  var GF_LOG = new Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) GF_EXP[j] = GF_EXP[j - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGenerator(ecLen) {
    var gen = [1];
    for (var n = 0; n < ecLen; n++) {
      var next = new Array(gen.length + 1).fill(0);
      for (var k = 0; k < gen.length; k++) {
        next[k] ^= gen[k];
        next[k + 1] ^= gfMul(gen[k], GF_EXP[n]);
      }
      gen = next;
    }
    return gen;
  }

  function rsRemainder(data, ecLen) {
    var gen = rsGenerator(ecLen);
    var res = new Array(ecLen).fill(0);
    for (var i = 0; i < data.length; i++) {
      var factor = data[i] ^ res[0];
      res.shift();
      res.push(0);
      if (factor !== 0) {
        for (var j = 0; j < ecLen; j++) res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
    return res;
  }

  /* ---------- 位元流 ---------- */

  function BitBuffer() { this.bits = []; }
  BitBuffer.prototype.push = function (val, len) {
    for (var i = len - 1; i >= 0; i--) this.bits.push((val >>> i) & 1);
  };
  BitBuffer.prototype.length = function () { return this.bits.length; };

  /* ---------- 編碼主流程 ---------- */

  function utf8Bytes(text) {
    var out = [];
    for (var i = 0; i < text.length; i++) {
      var c = text.charCodeAt(i);
      if (c >= 0xD800 && c <= 0xDBFF && i + 1 < text.length) {
        var d = text.charCodeAt(i + 1);
        if (d >= 0xDC00 && d <= 0xDFFF) {
          c = 0x10000 + ((c - 0xD800) << 10) + (d - 0xDC00);
          i++;
        }
      }
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0x10000) out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else out.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return out;
  }

  // 選擇版本：先找出「H 等級放得下」的最小版本，再從 H 往下挑實際可用的 ECL
  function pickVersionEcl(byteLen) {
    for (var v = 1; v <= 20; v++) {
      var maxH = DATA_CW[v - 1][3] - 2;   // 減去 4bit 模式 + 8bit 長度（實際為 2 bytes 開銷）
      if (byteLen <= maxH) {
        for (var e = 0; e < ECL_ORDER.length; e++) {
          var ecl = ECL_ORDER[e];
          var cap = DATA_CW[v - 1][ECL_INDEX[ecl]] - 2;
          if (byteLen <= cap) return { version: v, ecl: ecl };
        }
      }
    }
    // 放不下 H 時，退而求其次找 L
    for (var v2 = 1; v2 <= 20; v2++) {
      if (byteLen <= DATA_CW[v2 - 1][0] - 2) return { version: v2, ecl: 'L' };
    }
    return null;
  }

  function buildCodewords(bytes, version, ecl) {
    var dataCw = DATA_CW[version - 1][ECL_INDEX[ecl]];
    var buf = new BitBuffer();
    buf.push(0b0100, 4);                        // byte mode
    buf.push(bytes.length, version <= 9 ? 8 : 16);
    for (var i = 0; i < bytes.length; i++) buf.push(bytes[i], 8);

    var capBits = dataCw * 8;
    // terminator
    var term = Math.min(4, capBits - buf.length());
    if (term > 0) buf.push(0, term);
    // 補齊到 byte
    while (buf.length() % 8 !== 0) buf.bits.push(0);
    // pad
    var pad = [0xEC, 0x11], p = 0;
    while (buf.length() < capBits) {
      buf.push(pad[p++ % 2], 8);
    }

    // bits → bytes
    var bytesOut = [];
    for (var b = 0; b < buf.length(); b += 8) {
      var v = 0;
      for (var k = 0; k < 8; k++) v = (v << 1) | buf.bits[b + k];
      bytesOut.push(v);
    }
    return bytesOut;
  }

  function splitBlocks(dataBytes, version, ecl) {
    var spec = RS_BLOCK[version - 1][ecl];
    var ecLen = spec[0];
    var g1 = spec[1], g2 = spec[2] || [0, 0];
    var blocks = [];
    var off = 0;
    for (var i = 0; i < g1[0]; i++) {
      blocks.push(dataBytes.slice(off, off + g1[1]));
      off += g1[1];
    }
    for (var j = 0; j < g2[0]; j++) {
      blocks.push(dataBytes.slice(off, off + g2[1]));
      off += g2[1];
    }
    var ecBlocks = blocks.map(function (b) { return rsRemainder(b, ecLen); });
    return { blocks: blocks, ecBlocks: ecBlocks, ecLen: ecLen };
  }

  function interleave(split) {
    var out = [];
    var maxData = 0;
    split.blocks.forEach(function (b) { maxData = Math.max(maxData, b.length); });
    for (var i = 0; i < maxData; i++) {
      split.blocks.forEach(function (b) { if (i < b.length) out.push(b[i]); });
    }
    for (var j = 0; j < split.ecLen; j++) {
      split.ecBlocks.forEach(function (b) { if (j < b.length) out.push(b[j]); });
    }
    return out;
  }

  /* ---------- 矩陣繪製 ---------- */

  function buildMatrix(version, ecl, codewords, mask) {
    var size = version * 4 + 17;
    var m = [];
    var fn = [];
    for (var i = 0; i < size; i++) {
      m.push(new Array(size).fill(0));
      fn.push(new Array(size).fill(0));
    }

    function set(r, c, v) {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      m[r][c] = v ? 1 : 0;
      fn[r][c] = 1;
    }

    // 定位圖案（含分隔符）
    function finder(r0, c0) {
      for (var dr = -1; dr <= 7; dr++) {
        for (var dc = -1; dc <= 7; dc++) {
          var r = r0 + dr, c = c0 + dc;
          if (r < 0 || c < 0 || r >= size || c >= size) continue;
          var ring = (dr >= 0 && dr <= 6 && (dc === 0 || dc === 6)) ||
                     (dc >= 0 && dc <= 6 && (dr === 0 || dr === 6));
          var core = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          set(r, c, ring || core ? 1 : 0);
        }
      }
    }
    finder(0, 0); finder(0, size - 7); finder(size - 7, 0);

    // 時序圖案
    for (var t = 8; t < size - 8; t++) {
      var bit = (t % 2 === 0) ? 1 : 0;
      set(6, t, bit);
      set(t, 6, bit);
    }

    // 對齊圖案
    var al = ALIGN[version - 1] || [];
    for (var a = 0; a < al.length; a++) {
      for (var b = 0; b < al.length; b++) {
        var ar = al[a], ac = al[b];
        if ((ar === 6 && ac === 6) ||
            (ar === 6 && ac === size - 7) ||
            (ar === size - 7 && ac === 6)) continue;
        for (var dr2 = -2; dr2 <= 2; dr2++) {
          for (var dc2 = -2; dc2 <= 2; dc2++) {
            var ring2 = Math.max(Math.abs(dr2), Math.abs(dc2));
            set(ar + dr2, ac + dc2, ring2 !== 1 ? 1 : 0);
          }
        }
      }
    }

    // 格式資訊預留（兩份）
    for (var f = 0; f <= 8; f++) {
      if (f !== 6) { fn[8][f] = 1; fn[f][8] = 1; }
    }
    for (var g = 0; g < 8; g++) {
      fn[8][size - 1 - g] = 1;
      fn[size - 1 - g][8] = 1;
    }
    fn[size - 8][8] = 1;   // dark module

    // 版本資訊預留（v >= 7）
    if (version >= 7) {
      for (var vi = 0; vi < 18; vi++) {
        var vr = Math.floor(vi / 3), vc = size - 11 + (vi % 3);
        fn[vr][vc] = 1;
        fn[vc][vr] = 1;
      }
    }

    // 蛇形放置資料
    var bitIdx = 0;
    var totalBits = codewords.length * 8;
    var up = true;
    for (var col = size - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (var n = 0; n < size; n++) {
        var row = up ? (size - 1 - n) : n;
        for (var k = 0; k < 2; k++) {
          var cc = col - k;
          if (fn[row][cc]) continue;
          var v2 = 0;
          if (bitIdx < totalBits) {
            v2 = (codewords[bitIdx >> 3] >>> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
          }
          m[row][cc] = v2;
        }
      }
      up = !up;
    }

    // 套用掩碼（只作用在非功能模組上）
    for (var r3 = 0; r3 < size; r3++) {
      for (var c3 = 0; c3 < size; c3++) {
        if (fn[r3][c3]) continue;
        if (maskBit(mask, r3, c3)) m[r3][c3] ^= 1;
      }
    }

    // 寫入格式資訊
    applyFormat(m, size, ecl, mask);
    // 寫入版本資訊
    if (version >= 7) applyVersion(m, size, version);

    return m;
  }

  function maskBit(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    }
    return false;
  }

  function bchFormat(data) {
    var d = data << 10;
    for (var i = 14; i >= 10; i--) {
      if ((d >>> i) & 1) d ^= 0x537 << (i - 10);
    }
    return ((data << 10) | (d & 0x3FF)) ^ 0x5412;
  }

  function applyFormat(m, size, ecl, mask) {
    var data = (ECL_BITS[ecl] << 3) | mask;
    var bits = bchFormat(data);
    // 位置陣列：索引 0 = bit14（MSB），索引 14 = bit0
    var p1 = [
      [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
      [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
    ];
    var p2 = [
      [size - 1, 8], [size - 2, 8], [size - 3, 8], [size - 4, 8],
      [size - 5, 8], [size - 6, 8], [size - 7, 8],
      [8, size - 8], [8, size - 7], [8, size - 6], [8, size - 5],
      [8, size - 4], [8, size - 3], [8, size - 2], [8, size - 1]
    ];
    for (var i = 0; i < 15; i++) {
      var b = (bits >>> (14 - i)) & 1;
      m[p1[i][0]][p1[i][1]] = b;
      m[p2[i][0]][p2[i][1]] = b;
    }
    m[size - 8][8] = 1;
  }

  function applyVersion(m, size, version) {
    var v = version << 12;
    for (var i = 5; i >= 0; i--) {
      if ((v >>> (i + 12)) & 1) v ^= 0x1f25 << i;
    }
    var bits = ((version << 12) | (v & 0xFFF));
    for (var b = 0; b < 18; b++) {
      var bit = (bits >>> b) & 1;
      var r = Math.floor(b / 3);
      var c = size - 11 + (b % 3);
      m[r][c] = bit;
      m[c][r] = bit;
    }
  }

  /* ---------- 罰分（選掩碼用） ---------- */

  function penalty(m) {
    var size = m.length;
    var score = 0;
    var r, c;

    // 規則 1：連續 ≥5 同色
    for (r = 0; r < size; r++) {
      var color = m[r][0], len = 1;
      for (c = 1; c < size; c++) {
        if (m[r][c] === color) len++;
        else {
          if (len >= 5) score += 3 + (len - 5);
          color = m[r][c]; len = 1;
        }
      }
      if (len >= 5) score += 3 + (len - 5);
    }
    for (c = 0; c < size; c++) {
      var color2 = m[0][c], len2 = 1;
      for (r = 1; r < size; r++) {
        if (m[r][c] === color2) len2++;
        else {
          if (len2 >= 5) score += 3 + (len2 - 5);
          color2 = m[r][c]; len2 = 1;
        }
      }
      if (len2 >= 5) score += 3 + (len2 - 5);
    }

    // 規則 2：2x2 同色
    for (r = 0; r < size - 1; r++) {
      for (c = 0; c < size - 1; c++) {
        var v = m[r][c];
        if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3;
      }
    }

    // 規則 3：1:1:3:1:1 類似定位圖案
    var pat = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    var patRev = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    function matchRow(row, start, p) {
      for (var k = 0; k < 11; k++) if (row[start + k] !== p[k]) return false;
      return true;
    }
    for (r = 0; r < size; r++) {
      for (c = 0; c <= size - 11; c++) {
        if (matchRow(m[r], c, pat) || matchRow(m[r], c, patRev)) score += 40;
      }
    }
    var colArr = [];
    for (c = 0; c < size; c++) {
      colArr.length = 0;
      for (r = 0; r < size; r++) colArr.push(m[r][c]);
      for (var r2 = 0; r2 <= size - 11; r2++) {
        if (matchRow(colArr, r2, pat) || matchRow(colArr, r2, patRev)) score += 40;
      }
    }

    // 規則 4：深色比例偏離 50%
    var dark = 0;
    for (r = 0; r < size; r++) for (c = 0; c < size; c++) dark += m[r][c];
    var pct = (dark * 100) / (size * size);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;

    return score;
  }

  /* ---------- 對外 API ---------- */

  function encode(text) {
    if (typeof text !== 'string' || text.length === 0) return null;
    var bytes = utf8Bytes(text);
    var ve = pickVersionEcl(bytes.length);
    if (!ve) return null;

    var dataBytes = buildCodewords(bytes, ve.version, ve.ecl);
    var split = splitBlocks(dataBytes, ve.version, ve.ecl);
    var codewords = interleave(split);

    var best = null;
    for (var mask = 0; mask < 8; mask++) {
      var mat = buildMatrix(ve.version, ve.ecl, codewords, mask);
      var p = penalty(mat);
      if (!best || p < best.p) best = { m: mat, p: p, mask: mask };
    }
    return best.m;
  }

  global.BAILAN_QR = { encode: encode, version: '1.0.0' };
})(typeof window !== 'undefined' ? window : globalThis);
