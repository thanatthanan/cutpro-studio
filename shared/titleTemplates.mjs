// ============================================================
// เทมเพลตข้อความ: หน้าตาสำเร็จรูปที่เลือกจากแท็บ "ข้อความ" หรือเขียน "template": "<id>" ในไฟล์โปรเจกต์
// ขนาดเป็น px สำหรับจอที่ด้านสั้น 1080 (scaleTitle ปรับให้จอขนาดอื่น) · ข้อความตัวอย่างต้องเป็นคำกลาง ๆ เพราะ repo นี้เป็น public
// เพิ่มแบบใหม่: เติมรายการในหมวดของมัน หน้าคลัง ภาพตัวอย่าง และคำสั่ง cutpro เห็นเอง
// ============================================================

export const TITLE_GROUPS = {
  title: 'หัวเรื่อง',
  sub: 'ซับและคำพูด',
  travel: 'ท่องเที่ยว',
  sale: 'ขายของ',
  fun: 'วาไรตี้',
  neon: 'นีออนและเทค',
  hand: 'ลายมือน่ารัก',
  clean: 'เรียบหรู',
  thai: 'ไทย ๆ',
  basic: 'พื้นฐาน',
};

const font = (fontFamily, fontWeight = 'bold') => ({ fontFamily, fontWeight });
const stroke = (strokeColor, strokeWidth) => ({ strokeEnabled: true, strokeColor, strokeWidth });
const stroke2 = (stroke2Color, stroke2Width) => ({ stroke2Enabled: true, stroke2Color, stroke2Width });
const flat = { shadowEnabled: false };
const shadow = (shadowBlur, shadowOffsetY, shadowOpacity = 80, shadowColor = '#000000', shadowOffsetX = 0) => ({ shadowEnabled: true, shadowBlur, shadowOffsetX, shadowOffsetY, shadowOpacity, shadowColor });
/** กล่องหลังข้อความ ขอบห่างจากสระและวรรณยุกต์เท่ากันทุกฟอนต์ */
const frame = (boxShape, bgColor, more = {}) => ({ bgEnabled: true, boxShape, boxFit: 'text', bgColor, bgOpacity: 100, bgPadding: 34, bgRadius: 14, shadowEnabled: false, ...more });
/** กรอบที่มีแต่เส้น */
const lined = (boxShape, boxBorderColor, boxBorderWidth, more = {}) => ({ boxBorderEnabled: true, boxShape, boxFit: 'text', boxBorderColor, boxBorderWidth, bgPadding: 34, bgRadius: 0, ...more });
const border = (boxBorderColor, boxBorderWidth) => ({ boxBorderEnabled: true, boxBorderColor, boxBorderWidth });
const lift = (boxShadowBlur = 30, boxShadowOffsetY = 12, boxShadowOpacity = 40, boxShadowColor = '#000000') => ({ boxShadowEnabled: true, boxShadowBlur, boxShadowOffsetY, boxShadowOpacity, boxShadowColor });
const fade = (gradientColor, gradientMiddle = '', gradientAngle = 180) => ({ gradientEnabled: true, gradientColor, gradientMiddle, gradientAngle });
const deep = (depthColor, depthSize, depthAngle = 90) => ({ depthEnabled: true, depthColor, depthSize, depthAngle });
const glow = (glowColor, glowSize = 26) => ({ glowEnabled: true, glowColor, glowSize });
const enter = (animIn, animInDur = 0.45, animInBy = 'all') => ({ animIn, animInDur, animInBy });
const leave = (animOut = 'fade', animOutDur = 0.25, animOutBy = 'all') => ({ animOut, animOutDur, animOutBy });
const loop = (animLoop, animLoopSpeed = 100, accentColor) => ({ animLoop, animLoopSpeed, ...(accentColor && { accentColor }) });

const make = (group) => (id, name, content, style, more = {}) => ({ id, name, group, content, style: { balance: true, ...style }, ...more });
const [title, sub, travel, sale, fun, neon, hand, clean, thai, basic] = Object.keys(TITLE_GROUPS).map(make);

/** spot = ที่วางเมื่อเพิ่มใหม่: top | middle | bottom (ไม่ใส่ = middle) · rotation = เอียงกี่องศา */
export const TITLE_TEMPLATES = [
  // ---------- หัวเรื่อง ----------
  title('hook-3', 'เปิดเรื่อง 3 บรรทัด', 'พาไปดู\nทะเลหมอก\n📍 ยอดดอยเช้านี้', {
    ...font('K2D', 800), fontSize: 150, lineHeight: 1.12, color: '#ffffff', ...stroke('#0b0b0b', 11), ...shadow(18, 8, 70),
    lines: [{ size: 50, color: '#7dffd0' }, {}, { size: 46, color: '#ffe14d' }], ...enter('pop', 0.8, 'line'), ...leave(),
  }),
  title('big-white', 'ขาวขอบดำ ตัวใหญ่', 'ห้ามพลาด!', {
    ...font('K2D', 800), fontSize: 170, color: '#ffffff', ...stroke('#000000', 14), ...shadow(0, 12, 100), ...enter('stamp', 0.4), ...leave(),
  }),
  title('two-tone', 'สองสี เน้นบรรทัดล่าง', 'กินทั้งวัน\nไม่ถึงร้อย', {
    ...font('Sukhumvit Set'), fontSize: 140, lineHeight: 1.18, color: '#ffffff', ...stroke('#101010', 10), ...shadow(14, 6, 70),
    lines: [{ size: 72 }, { color: '#ffd600' }], ...enter('rise', 0.6, 'line'), ...leave(),
  }),
  title('double-red', 'ขอบสองชั้น แดงขาว', 'ลองครั้งแรก\nถึงกับอึ้ง', {
    ...font('K2D', 800), fontSize: 132, lineHeight: 1.16, color: '#ffffff', ...stroke('#e01b1b', 11), ...stroke2('#ffffff', 9), ...shadow(0, 10, 85, '#5c0000'), ...enter('pop', 0.45), ...leave(),
  }),
  title('double-yellow', 'ขอบสองชั้น เหลืองดำ', 'สูตรลับ\nที่ร้านไม่บอก', {
    ...font('Kodchasan'), fontSize: 128, lineHeight: 1.2, color: '#1a1a1a', ...stroke('#ffe600', 13), ...stroke2('#1a1a1a', 7), ...flat, ...enter('pop', 0.45, 'line'), ...leave(),
  }),
  title('block-3d', 'ตัวหนา 3 มิติ', 'เปิดแล้ววันนี้', {
    ...font('K2D', 800), fontSize: 150, color: '#ffd92e', ...stroke('#7a1200', 6), ...deep('#7a1200', 20, 70), ...flat, ...enter('drop', 0.9, 'char'), ...leave(),
  }),
  title('question', 'เปิดด้วยคำถาม', 'รู้ไหม?\nทำไมคนต่อคิวทุกวัน', {
    ...font('Sukhumvit Set'), fontSize: 92, lineHeight: 1.45, color: '#111111', ...frame('lines', '#ffffff', { bgRadius: 16 }), ...lift(24, 10, 35),
    lines: [{ size: 130, color: '#e01b1b' }, {}], ...enter('mask', 0.7, 'line'), ...leave(),
  }),
  title('count', 'จัดอันดับ ตัวเลขใหญ่', '5\nที่เที่ยวต้องไปสักครั้ง', {
    ...font('K2D', 800), fontSize: 84, lineHeight: 1.0, color: '#ffffff', ...stroke('#0b2a4a', 9), ...shadow(16, 8, 70),
    lines: [{ size: 330, color: '#ffe14d', gradientEnabled: true, gradientColor: '#ff8a00', strokeWidth: 13 }, {}], ...enter('stamp', 0.7, 'line'), ...leave(),
  }),
  title('sunset', 'ไล่สีพระอาทิตย์ตก', 'เย็นนี้ที่ริมทะเล', {
    ...font('K2D', 800), fontSize: 130, color: '#fff176', ...fade('#ff3d71', '#ff9d2e'), ...stroke('#ffffff', 9), ...shadow(20, 8, 55, '#5b0030'), ...enter('zoom', 0.5), ...leave(),
  }),
  title('slab', 'แถบทีละบรรทัด', 'ถูกและดี\nมีอยู่จริง', {
    ...font('K2D', 800), fontSize: 120, lineHeight: 1.3, color: '#141414', ...frame('lines', '#ffdd00', { bgRadius: 0, bgPadding: 38 }), ...enter('wipe', 0.5, 'line'), ...leave(),
  }),

  // ---------- ซับและคำพูด ----------
  sub('sub-box', 'กล่องดำโปร่ง', 'วันนี้พามากินร้านเด็ดในซอยเล็ก ๆ', {
    ...font('Sukhumvit Set', 600), fontSize: 60, lineHeight: 1.35, color: '#ffffff', ...frame('rect', '#000000', { bgOpacity: 62, bgPadding: 32 }),
  }, { spot: 'bottom' }),
  sub('sub-outline', 'ขาวขอบดำ อ่านง่าย', 'วันนี้พามากินร้านเด็ดในซอยเล็ก ๆ', {
    ...font('K2D', 700), fontSize: 68, lineHeight: 1.25, color: '#ffffff', ...stroke('#000000', 8), ...shadow(8, 4, 70),
  }, { spot: 'bottom' }),
  sub('sub-yellow', 'เหลืองขอบดำ', 'บอกเลยว่ารอบนี้ไม่ธรรมดา', {
    ...font('K2D', 800), fontSize: 72, lineHeight: 1.25, color: '#ffe600', ...stroke('#000000', 9), ...flat, ...enter('pop', 0.25),
  }, { spot: 'bottom' }),
  sub('sub-lines', 'แถบขาวตามบรรทัด', 'ใครมาแถวนี้\nต้องแวะร้านนี้ก่อนกลับ', {
    ...font('Sukhumvit Set'), fontSize: 62, lineHeight: 1.45, color: '#111111', ...frame('lines', '#ffffff', { bgRadius: 14, bgPadding: 30 }), ...lift(16, 6, 30),
  }, { spot: 'bottom' }),
  sub('karaoke', 'ไล่สีทีละคำ', 'ร้องตามไปด้วยกันทีละคำ', {
    ...font('K2D', 800), fontSize: 74, lineHeight: 1.25, color: '#ffffff', ...stroke('#101010', 9), ...shadow(8, 4, 60), ...loop('karaoke', 100, '#ffe14d'),
  }, { spot: 'bottom' }),
  sub('spotlight', 'เน้นคำที่กำลังพูด', 'พูดถึงคำไหนคำนั้นเด้งขึ้นมา', {
    ...font('K2D', 800), fontSize: 78, lineHeight: 1.3, color: '#ffffff', ...stroke('#101010', 10), ...shadow(8, 4, 60), ...loop('spotlight', 100, '#5dff6e'),
  }, { spot: 'bottom' }),
  sub('word-box', 'กล่องวิ่งตามคำ', 'กล่องสีวิ่งตามคำที่กำลังพูด', {
    ...font('Sukhumvit Set'), fontSize: 74, lineHeight: 1.35, color: '#ffffff', ...shadow(10, 3, 80), ...loop('wordbox', 100, '#e5264b'),
  }, { spot: 'bottom' }),
  sub('one-word', 'ขึ้นทีละคำ ตัวใหญ่', 'ดู ให้ จบ แล้ว จะ เข้าใจ', {
    ...font('K2D', 800), fontSize: 190, color: '#ffffff', ...stroke('#000000', 15), ...shadow(0, 10, 90), ...loop('solo'),
  }),
  sub('typing', 'พิมพ์ทีละตัว', 'กำลังพิมพ์ให้อ่านทีละตัว...', {
    ...font('Sarabun', 600), fontSize: 60, lineHeight: 1.4, color: '#f5f5f5', align: 'left', ...frame('rect', '#111111', { bgOpacity: 82, bgRadius: 10 }), ...enter('type', 1.6, 'char'),
  }, { spot: 'bottom' }),
  sub('speech', 'กรอบคำพูด', 'อันนี้อร่อยจริง\nไม่ได้โม้', {
    ...font('Mali'), fontSize: 70, lineHeight: 1.3, color: '#1a1a1a', ...frame('bubble', '#ffffff', { bgRadius: 40, bgPadding: 42 }), ...border('#1a1a1a', 6), ...enter('pop', 0.35), ...leave('zoom', 0.2),
  }),

  // ---------- ท่องเที่ยว ----------
  travel('place', 'ปักหมุดสถานที่', '📍 น้ำตกในป่าใหญ่\nเดินเข้าไป 15 นาที', {
    ...font('Sukhumvit Set'), fontSize: 66, lineHeight: 1.32, color: '#ffffff', align: 'left', ...frame('bar', '#0f1a17', { bgOpacity: 78, bgRadius: 10, bgPadding: 36, boxAccent: '#ffd23f' }),
    lines: [{}, { size: 66, color: '#d8efe6', fontWeight: 500 }], ...enter('left', 0.45), ...leave('left', 0.3),
  }),
  travel('road-sign', 'ป้ายบอกทาง', 'จุดชมวิว 500 ม.', {
    ...font('K2D', 700), fontSize: 82, color: '#ffffff', ...frame('arrow', '#0b6b3a', { bgRadius: 16, bgPadding: 40 }), ...border('#ffffff', 7), ...lift(18, 8, 45), ...enter('left', 0.5), ...leave('fade', 0.2),
  }),
  travel('boarding', 'ตั๋วเดินทาง', 'กรุงเทพฯ → ทะเลใต้\nออกเดินทาง 06:40 น.', {
    ...font('Chakra Petch'), fontSize: 66, lineHeight: 1.36, color: '#17324d', ...frame('ticket', '#fff8e7', { bgPadding: 44, bgRadius: 18, boxAccent: '#ef5350' }), ...lift(22, 10, 40),
    lines: [{}, { size: 64, color: '#c0392b' }], ...enter('rise', 0.5), ...leave(),
  }),
  travel('trip-day', 'วันที่ของทริป', 'วันที่ 1\nออกจากบ้านตั้งแต่ตีห้า', {
    ...font('Fahkwang', 600), fontSize: 130, lineHeight: 1.25, color: '#ffffff', ...lined('rails', '#ffffff', 4, { bgPadding: 46 }), ...shadow(16, 4, 60),
    lines: [{}, { size: 42, fontFamily: 'Sarabun', fontWeight: 500, letterSpacing: 2 }], ...enter('fade', 0.6), ...leave('fade', 0.4),
  }),
  travel('clock', 'ป้ายเวลา', '🕒 07:30 น.', {
    ...font('K2D', 700), fontSize: 56, color: '#1a1a1a', ...frame('pill', '#ffffff', { bgPadding: 38 }), ...lift(14, 5, 35), ...enter('pop', 0.35), ...leave('fade', 0.2),
  }, { spot: 'top' }),
  travel('passport', 'ตราปั๊มพาสปอร์ต', 'มาถึงแล้ว\n★ ผ่านด่าน ★', {
    ...font('Chakra Petch'), fontSize: 92, lineHeight: 1.25, color: '#d32f2f', ...lined('double', '#d32f2f', 9, { bgEnabled: true, bgColor: '#fffaf0', bgOpacity: 88, bgRadius: 18, bgPadding: 44 }), ...flat,
    lines: [{}, { size: 52, letterSpacing: 4 }], ...enter('stamp', 0.4), ...leave('fade', 0.2),
  }, { rotation: -8 }),
  travel('film', 'แผ่นฟิล์ม', 'ภาพนี้ต้องเก็บไว้', {
    ...font('Bai Jamjuree', 600), fontSize: 76, color: '#fff6df', ...frame('film', '#161616', { bgPadding: 40, bgRadius: 6, boxAccent: '#fff6df' }), ...enter('wipe', 0.6), ...leave(),
  }),
  travel('wood', 'ป้ายไม้', 'ทางเข้าหมู่บ้าน', {
    ...font('Mali'), fontSize: 88, color: '#fff1d0', ...frame('double', '#8a5427', { bgPadding: 46, bgRadius: 20, bgGradientEnabled: true, bgGradientColor: '#5f3513' }), ...border('#e0b676', 6), ...lift(20, 12, 50), ...shadow(0, 4, 70, '#3a1e08'), ...enter('drop', 0.6), ...leave('fade', 0.2), ...loop('swing', 60),
  }),
  travel('chapter', 'ชื่อบท แถบเฉียง', 'ช่วงบ่าย ลุยตลาดน้ำ', {
    ...font('K2D', 700), fontSize: 78, color: '#ffffff', ...frame('slant', '#0d47a1', { bgPadding: 40, bgRadius: 8, boxAccent: '#ffca28' }), ...enter('left', 0.45), ...leave('left', 0.3),
  }),

  // ---------- ขายของ ----------
  sale('sale-tag', 'ป้ายราคาห้อย', '฿199\nส่งถึงบ้าน', {
    ...font('K2D', 800), fontSize: 150, lineHeight: 1.1, color: '#ffffff', ...frame('tag', '#e53935', { bgRadius: 20, bgPadding: 40 }), ...lift(22, 10, 40),
    lines: [{}, { size: 38, fontWeight: 600, color: '#ffe9c9' }], ...enter('pop', 0.4), ...leave('fade', 0.2), ...loop('swing', 70),
  }, { rotation: -4 }),
  sale('price-cut', 'ลดจากราคาเดิม', '฿590\n฿299', {
    ...font('K2D', 800), fontSize: 180, lineHeight: 1.12, color: '#ffe600', ...stroke('#b00020', 12), ...stroke2('#ffffff', 8), ...flat,
    lines: [{ size: 48, color: '#ffffff', strike: true, strikeColor: '#ff1744' }, {}], ...enter('pop', 0.7, 'line'), ...leave(), ...loop('pulse'),
  }),
  sale('boom', 'ระเบิดลดราคา', 'ลด\n50%', {
    ...font('K2D', 800), fontSize: 190, lineHeight: 1.05, color: '#ffffff', ...stroke('#8a0000', 8), ...frame('burst', '#e5131d', { bgPadding: 6 }), ...border('#ffe600', 12),
    lines: [{ size: 52, color: '#ffe600' }, {}], ...enter('spin', 0.5), ...leave('zoom', 0.2), ...loop('pulse'),
  }, { rotation: -6 }),
  sale('flash', 'แฟลชเซลล์', '⚡ นาทีทอง ลดพิเศษ', {
    ...font('Chakra Petch'), italic: true, fontSize: 86, color: '#ffffff', ...frame('slant', '#ff3d00', { bgPadding: 44, bgRadius: 6, bgGradientEnabled: true, bgGradientColor: '#d5006d', bgGradientAngle: 90, boxAccent: '#ffea00' }), ...enter('right', 0.4), ...leave('right', 0.25), ...loop('shine'),
  }),
  sale('coupon', 'คูปองส่วนลด', 'โค้ดลด 100 บาท\nเก็บก่อนหมดเขต', {
    ...font('K2D', 800), fontSize: 84, lineHeight: 1.25, color: '#c62828', ...frame('ticket', '#fff3c4', { bgPadding: 46, bgRadius: 16, boxAccent: '#e53935' }), ...border('#e53935', 5), ...lift(20, 8, 35),
    lines: [{}, { size: 50, color: '#5d4037', fontWeight: 600 }], ...enter('flip', 0.45), ...leave('fade', 0.2), ...loop('shine', 80),
  }),
  sale('shop-orange', 'ป้ายส้มร้านค้า', 'ของมันต้องมี', {
    ...font('Sukhumvit Set'), fontSize: 84, color: '#ffffff', ...frame('rect', '#ee4d2d', { bgRadius: 20, bgPadding: 40 }), ...lift(20, 8, 35), ...enter('pop', 0.35), ...leave('fade', 0.2),
  }),
  sale('new-in', 'ริบบิ้นของใหม่', 'มาใหม่ล่าสุด', {
    ...font('K2D', 800), fontSize: 84, color: '#ffffff', ...frame('ribbon', '#d81b60', { bgPadding: 40 }), ...lift(16, 8, 35), ...enter('stretch', 0.5), ...leave('fade', 0.2),
  }),
  sale('hurry', 'รีบเลย เหลือน้อย', 'เหลือไม่ถึง 10 ชิ้น!', {
    ...font('K2D', 800), fontSize: 84, color: '#ffffff', ...frame('rect', '#c40018', { bgRadius: 12, bgPadding: 38 }), ...border('#ffffff', 6), ...enter('pop', 0.3), ...leave('fade', 0.2), ...loop('shake'),
  }),
  sale('stars', 'รีวิวห้าดาว', '★★★★★\nใช้ดีจนต้องบอกต่อ', {
    ...font('Sukhumvit Set'), fontSize: 66, lineHeight: 1.4, color: '#222222', ...frame('rect', '#ffffff', { bgRadius: 28, bgPadding: 46 }), ...lift(30, 12, 35),
    lines: [{ size: 104, color: '#ffb300', letterSpacing: 6 }, {}], ...enter('rise', 0.5), ...leave(),
  }),
  sale('free-ship', 'ส่งฟรี', '✓ ส่งฟรีทั่วไทย', {
    ...font('K2D', 700), fontSize: 72, color: '#ffffff', ...frame('pill', '#00a152', { bgPadding: 44 }), ...border('#ffffff', 5), ...lift(16, 6, 35), ...enter('pop', 0.35), ...leave('fade', 0.2),
  }),
  sale('basket', 'ชวนกดตะกร้า', 'กดตะกร้าได้เลย 👇', {
    ...font('K2D', 800), fontSize: 88, color: '#ffffff', ...stroke('#e64a19', 11), ...stroke2('#ffffff', 7), ...flat, ...enter('pop', 0.35), ...leave('fade', 0.2), ...loop('jump'),
  }, { spot: 'bottom' }),

  // ---------- วาไรตี้ ----------
  fun('variety', 'วาไรตี้ ขอบสองชั้น', 'งานเข้าแล้ว!', {
    ...font('Krungthep'), fontSize: 150, color: '#fff200', ...stroke('#d50000', 12), ...stroke2('#ffffff', 8), ...shadow(0, 12, 70), ...enter('pop', 0.7, 'char'), ...leave('fade', 0.2),
  }, { rotation: -4 }),
  fun('shout', 'ตะโกน', 'หา!?', {
    ...font('K2D', 800), fontSize: 170, color: '#e60012', ...frame('burst', '#ffffff', { bgPadding: 16 }), ...border('#111111', 9), ...enter('stamp', 0.3), ...leave('fade', 0.15), ...loop('shake', 130),
  }, { rotation: -7 }),
  fun('think', 'คิดในใจ', 'จะกินหมดไหมเนี่ย', {
    ...font('Mali', 600), fontSize: 72, color: '#37474f', ...frame('cloud', '#ffffff', { bgPadding: 36 }), ...border('#37474f', 5), ...enter('zoom', 0.45), ...leave('zoom', 0.25), ...loop('float'),
  }),
  fun('wow', 'ว้าว เด้งเป็นคลื่น', 'อลังการมาก', {
    ...font('Kodchasan'), fontSize: 150, color: '#fff59d', ...fade('#ff9100'), ...stroke('#6a1b9a', 12), ...stroke2('#ffffff', 7), ...deep('#4a148c', 12), ...flat, ...enter('hop', 0.7, 'char'), ...leave('fade', 0.2), ...loop('wave'),
  }),
  fun('silence', 'เงียบกริบ', '...เงียบกริบ...', {
    ...font('Niramit', 500), italic: true, fontSize: 76, color: '#dfe7ec', letterSpacing: 8, ...shadow(18, 3, 70), ...enter('blur', 0.9), ...leave('blur', 0.6),
  }),
  fun('look-here', 'ชี้ตรงนี้', 'ดูตรงนี้ก่อน', {
    ...font('K2D', 800), fontSize: 92, color: '#1a1a1a', ...frame('arrow', '#ffe600', { bgRadius: 10, bgPadding: 40 }), ...border('#1a1a1a', 7), ...enter('left', 0.35), ...leave('fade', 0.2), ...loop('pulse', 120),
  }),
  fun('laugh', 'ขำสีรุ้ง', '555555', {
    ...font('K2D', 800), fontSize: 190, color: '#ffffff', ...stroke('#ffffff', 10), ...shadow(0, 10, 60), ...enter('drop', 0.8, 'char'), ...leave('fade', 0.2), ...loop('rainbow', 120),
  }, { rotation: 5 }),
  fun('news', 'แถบข่าวด่วน', 'ข่าวด่วน\nแมวหนีเที่ยวกลับบ้านแล้ว', {
    ...font('Sukhumvit Set'), fontSize: 64, lineHeight: 1.42, color: '#ffffff', align: 'left', ...frame('lines', '#0d1b3e', { bgRadius: 0, bgPadding: 32 }),
    lines: [{ size: 86, color: '#ffeb3b' }, {}], ...enter('wipe', 0.6), ...leave('fade', 0.2),
  }, { spot: 'bottom' }),
  fun('approved', 'ตราผ่าน', 'ผ่าน!', {
    ...font('K2D', 800), fontSize: 170, color: '#00a152', ...lined('double', '#00a152', 14, { bgPadding: 46, bgRadius: 26, bgEnabled: true, bgColor: '#ffffff', bgOpacity: 86 }), ...flat, ...enter('stamp', 0.35), ...leave('fade', 0.2),
  }, { rotation: -10 }),

  // ---------- นีออนและเทค ----------
  neon('neon-pink', 'นีออนชมพู ติด ๆ ดับ ๆ', 'คืนนี้มีเรื่อง', {
    ...font('Bai Jamjuree', 600), fontSize: 124, color: '#ffe3f6', ...stroke('#ff2bd6', 3), ...glow('#ff2bd6', 34), ...flat, ...enter('fade', 0.3), ...leave(), ...loop('flicker'),
  }),
  neon('neon-line', 'เส้นนีออนกลวง', 'เปิดถึงตีสอง', {
    ...font('K2D', 700), fontSize: 130, color: '#00e5ff', hollow: true, ...stroke('#8ff6ff', 4), ...glow('#00c8ff', 28), ...flat, ...enter('wipe', 0.7), ...leave(),
  }),
  neon('neon-sign', 'ป้ายไฟมีกรอบ', 'ร้านลับ\nหลังตลาด', {
    ...font('Mali', 600), fontSize: 104, lineHeight: 1.3, color: '#fff3c9', ...stroke('#ff9d00', 3), ...glow('#ff8a00', 26), ...flat, ...lined('rect', '#7df9ff', 7, { bgRadius: 40, bgPadding: 54 }), ...lift(36, 0, 100, '#00b8ff'), ...enter('fade', 0.4), ...leave(), ...loop('flicker', 80),
  }),
  neon('glitch', 'จอซ่า', 'สัญญาณขาดหาย', {
    ...font('Chakra Petch'), fontSize: 118, color: '#ffffff', ...flat, ...enter('glitch', 0.6), ...leave('glitch', 0.4), ...loop('glitch'),
  }),
  neon('cyber', 'ป้ายไซเบอร์', 'ระบบพร้อมทำงาน', {
    ...font('Chakra Petch', 600), fontSize: 78, color: '#7df9ff', letterSpacing: 2, ...frame('hex', '#071a2b', { bgOpacity: 88, bgPadding: 46, boxAccent: '#00e5ff' }), ...border('#00e5ff', 5), ...lift(26, 0, 90, '#00b8ff'), ...enter('stretch', 0.45), ...leave('stretch', 0.3),
  }),
  neon('candy', 'ไล่สีลูกกวาด', 'หวานละมุน', {
    ...font('Kodchasan'), fontSize: 144, color: '#ff5fa2', ...fade('#6a8dff', '#c86bff', 90), ...stroke('#ffffff', 10), ...shadow(18, 8, 45, '#5a2a82'), ...enter('pop', 0.45), ...leave(),
  }),
  neon('chrome', 'โลหะเงาวับ', 'พลังเต็มพิกัด', {
    ...font('K2D', 800), italic: true, fontSize: 132, color: '#ffffff', ...fade('#f1f4f7', '#7d8b99'), ...stroke('#1c2733', 7), ...shadow(14, 8, 70), ...enter('zoom', 0.4), ...leave(), ...loop('shine'),
  }),
  neon('terminal', 'หน้าต่างคอม', 'กำลังค้นหา...\nพบแล้ว 1 รายการ', {
    ...font('Ayuthaya', 'normal'), fontSize: 58, lineHeight: 1.5, color: '#7dff9b', align: 'left', ...frame('window', '#0c1210', { bgOpacity: 94, bgRadius: 18, bgPadding: 42, boxAccent: '#2b3a36' }), ...lift(30, 12, 50), ...enter('type', 1.8, 'char'), ...leave(),
  }),

  // ---------- ลายมือน่ารัก ----------
  hand('cute-pink', 'ลายมือขอบชมพู', 'น่ารักเกินไปแล้ว', {
    ...font('Mali'), fontSize: 112, color: '#ffffff', ...stroke('#ff6fa8', 11), ...stroke2('#ffffff', 6), ...flat, ...enter('pop', 0.6, 'word'), ...leave(),
  }),
  hand('tape', 'เทปกาวพาสเทล', 'จดไว้กันลืม', {
    ...font('Mali', 600), fontSize: 84, color: '#4a4a4a', ...frame('tape', '#bfe6d6', { bgOpacity: 92, bgPadding: 44 }), ...enter('rise', 0.4), ...leave(),
  }, { rotation: -3 }),
  hand('torn', 'กระดาษฉีก', 'ความลับ\nของสูตรนี้', {
    ...font('Mali'), fontSize: 96, lineHeight: 1.3, color: '#3b2f2f', ...frame('torn', '#fffdf5', { bgPadding: 46, boxAccent: '#d9cdb4' }), ...lift(20, 10, 40), ...enter('drop', 0.6), ...leave(),
  }, { rotation: 2 }),
  hand('marker', 'ปากกาไฮไลต์', 'ตรงนี้สำคัญมาก\nอ่านให้จบ', {
    ...font('Sukhumvit Set'), fontSize: 86, lineHeight: 1.5, color: '#1a1a1a', ...frame('marker', '#fff04d', { bgOpacity: 95, bgPadding: 28 }), ...enter('wipe', 0.8), ...leave(),
  }),
  hand('circled', 'วงแดง', 'ข้อนี้แหละ', {
    ...font('Mali'), fontSize: 104, color: '#ffffff', ...stroke('#1a1a1a', 7), ...flat, ...lined('circled', '#ff1744', 9, { bgPadding: 34 }), ...enter('wipe', 0.6), ...leave(),
  }),
  hand('swoosh', 'ตวัดเส้นใต้', 'ของจริงไม่จกตา', {
    ...font('Kodchasan'), fontSize: 110, color: '#ffffff', ...shadow(14, 5, 70), ...lined('swoosh', '#ffca28', 11, { bgPadding: 24 }), ...enter('wipe', 0.6), ...leave(),
  }),
  hand('diary', 'บันทึกประจำวัน', 'วันนี้อากาศดี\nเลยออกมาเดินเล่น', {
    ...font('Charm'), fontSize: 100, lineHeight: 1.4, color: '#ffffff', ...shadow(16, 4, 75), ...enter('blur', 0.8), ...leave('fade', 0.4),
  }),
  hand('chat', 'ข้อความแชต', 'ถึงไหนแล้ว?\nรออยู่หน้าร้านนะ', {
    ...font('Sukhumvit Set', 600), fontSize: 64, lineHeight: 1.36, color: '#0c2b12', align: 'left', ...frame('chat', '#8fe07a', { bgRadius: 44, bgPadding: 42 }), ...lift(14, 5, 25), ...enter('pop', 0.3), ...leave('fade', 0.2),
  }),
  hand('pastel', 'แคปซูลพาสเทล', 'ร้านนี้มุมถ่ายรูปเยอะ', {
    ...font('Kodchasan', 600), fontSize: 68, color: '#5b3b8c', ...frame('pill', '#eadcff', { bgPadding: 46 }), ...border('#ffffff', 7), ...lift(16, 6, 28, '#5b3b8c'), ...enter('pop', 0.4), ...leave(),
  }),
  hand('sketch', 'กรอบวาดมือ', 'ไอเดียวันนี้', {
    ...font('Mali'), fontSize: 100, color: '#1f2d3d', ...frame('sketch', '#ffffff', { bgPadding: 46 }), ...border('#1f2d3d', 6), ...enter('zoom', 0.4), ...leave(),
  }),

  // ---------- เรียบหรู ----------
  clean('gold', 'ทองเงาวับ', 'ค่ำคืนพิเศษ', {
    ...font('Fahkwang'), fontSize: 132, color: '#fff6c8', ...fade('#a8741a', '#e8c15a'), ...stroke('#3a2500', 3), ...shadow(18, 6, 70), ...enter('fade', 0.7), ...leave('fade', 0.4), ...loop('shine', 60),
  }),
  clean('rails', 'เส้นบนล่าง', 'เรื่องเล่าจากภูเขา', {
    ...font('Bai Jamjuree', 500), fontSize: 84, letterSpacing: 4, color: '#ffffff', ...lined('rails', '#ffffff', 3, { bgPadding: 44 }), ...shadow(14, 3, 60), ...enter('stretch', 0.6), ...leave('fade', 0.4),
  }),
  clean('viewfinder', 'มุมกล้อง', 'กำลังบันทึก', {
    ...font('Chakra Petch', 500), fontSize: 84, letterSpacing: 3, color: '#ffffff', ...lined('corners', '#ffffff', 6, { bgPadding: 58 }), ...shadow(12, 3, 60), ...enter('zoom', 0.45), ...leave(),
  }),
  clean('cinema', 'ชื่อหนัง', 'ทางกลับบ้าน\nบันทึกการเดินทาง', {
    ...font('Sarabun', 300), fontSize: 124, lineHeight: 1.3, letterSpacing: 14, color: '#ffffff', ...shadow(22, 3, 55),
    lines: [{}, { size: 36, letterSpacing: 6, fontWeight: 400 }], ...enter('gather', 1.4, 'char'), ...leave('fade', 0.6),
  }),
  clean('magazine', 'ปกนิตยสาร', 'ฉบับหน้าร้อน\nทะเล', {
    ...font('Fahkwang', 700), fontSize: 230, lineHeight: 1.05, color: '#ffffff', align: 'left', ...shadow(24, 6, 45),
    lines: [{ size: 24, fontFamily: 'Sarabun', fontWeight: 600, letterSpacing: 4 }, {}], ...enter('mask', 0.8, 'line'), ...leave(),
  }),
  clean('glass', 'การ์ดขาวโปร่ง', 'พักสายตาสักนิด\nแล้วค่อยไปต่อ', {
    ...font('Sukhumvit Set', 600), fontSize: 70, lineHeight: 1.4, color: '#1d2b33', ...frame('rect', '#ffffff', { bgOpacity: 78, bgRadius: 32, bgPadding: 50 }), ...lift(34, 12, 30), ...enter('rise', 0.5), ...leave(),
  }),
  clean('name', 'ชื่อผู้พูด', 'ชื่อผู้พูด\nตำแหน่งหรือช่อง', {
    ...font('Sukhumvit Set'), fontSize: 64, lineHeight: 1.34, color: '#ffffff', align: 'left', ...frame('bar', '#10151c', { bgOpacity: 84, bgRadius: 4, bgPadding: 34, boxAccent: '#4fc3f7' }),
    lines: [{}, { size: 60, color: '#b8c7d3', fontWeight: 500 }], ...enter('wipe', 0.5), ...leave('fade', 0.3),
  }, { spot: 'bottom' }),
  clean('midnight', 'การ์ดไล่สีเข้ม', 'สรุปสั้น ๆ\nใน 30 วินาที', {
    ...font('K2D', 700), fontSize: 84, lineHeight: 1.3, color: '#ffffff', ...frame('rect', '#2b1055', { bgGradientEnabled: true, bgGradientColor: '#7597de', bgGradientAngle: 135, bgRadius: 30, bgPadding: 50 }), ...lift(30, 12, 40), ...enter('zoom', 0.45), ...leave(),
  }),
  clean('quote', 'คำคม', '“ไปช้า ๆ\nแต่ไปให้ถึง”', {
    ...font('Charmonman'), fontSize: 106, lineHeight: 1.75, color: '#ffffff', ...shadow(18, 4, 75), ...enter('fade', 0.9, 'line'), ...leave('fade', 0.5),
  }),

  // ---------- ไทย ๆ ----------
  thai('thai-red', 'ย่อมุมแดงทอง', 'ของดีเมืองไทย', {
    ...font('Srisakdi'), fontSize: 104, color: '#ffe9a8', ...frame('thai', '#7a1420', { bgPadding: 48, bgGradientEnabled: true, bgGradientColor: '#4f0a14' }), ...border('#e5b94e', 6), ...lift(24, 10, 45), ...enter('stretch', 0.6), ...leave('fade', 0.3),
  }),
  thai('thai-green', 'ย่อมุมเขียวทอง', 'งานบุญประจำปี\nเชิญทุกท่าน', {
    ...font('Fahkwang', 700), fontSize: 82, lineHeight: 1.36, color: '#ffffff', ...frame('thai', '#0f4d3a', { bgPadding: 50 }), ...border('#f0cf73', 6), ...lift(24, 10, 45),
    lines: [{ color: '#ffe59a' }, { size: 72 }], ...enter('zoom', 0.5), ...leave('fade', 0.3),
  }),
  thai('temple-fair', 'งานวัด', 'มาแล้วจ้า\nงานวัดบ้านเรา', {
    ...font('Krungthep'), fontSize: 124, lineHeight: 1.2, color: '#fff35c', ...fade('#ff9d00'), gradientByLine: true, ...stroke('#c2185b', 11), ...stroke2('#ffffff', 7), ...deep('#4a148c', 14, 80), ...flat, ...enter('pop', 0.6, 'line'), ...leave('fade', 0.2), ...loop('pulse', 80),
  }),
  thai('movie-poster', 'ใบปิดหนังเก่า', 'คู่ใจนักเดินทาง', {
    ...font('Silom'), fontSize: 122, color: '#ffef62', ...fade('#e53935', '#ff9800'), ...stroke('#ffffff', 7), ...deep('#1a237e', 18, 60), ...flat, ...enter('zoom', 0.6), ...leave('fade', 0.3),
  }, { rotation: -5 }),
  thai('street-food', 'ป้ายร้านรถเข็น', 'ก๋วยเตี๋ยวเรือ\nเจ้าเก่า ชามใหญ่', {
    ...font('Krungthep'), fontSize: 112, lineHeight: 1.24, color: '#d50000', ...frame('rect', '#ffea3d', { bgRadius: 10, bgPadding: 44 }), ...border('#0d47a1', 9), ...lift(16, 8, 35),
    lines: [{}, { size: 56, color: '#0d47a1' }], ...enter('drop', 0.6), ...leave('fade', 0.2),
  }),
  thai('poem', 'บทกลอน', 'ลมพัดใบไม้ไหว\nใจลอยไปไกลแสนไกล', {
    ...font('Srisakdi'), fontSize: 92, lineHeight: 1.5, color: '#fff7dc', ...shadow(18, 4, 80), ...enter('fade', 1.2, 'word'), ...leave('fade', 0.5),
  }),

  // ---------- พื้นฐาน (แบบสำเร็จรูปชุดแรกของแอป หน้าตาคงเดิม) ----------
  basic('yt-sub', 'YouTube ซับล่าง', 'ซับไตเติลล่างจอ', { fontSize: 48, color: '#ffffff', bgEnabled: true, bgColor: '#000000' }, { spot: 'bottom' }),
  basic('tiktok-center', 'TikTok กลางจอ', 'ข้อความกลางจอ', { fontSize: 64, color: '#ffeb3b', bgEnabled: true, bgColor: '#000000' }),
  basic('chapter-big', 'หัวข้อใหญ่', 'หัวข้อใหญ่', { fontSize: 80, color: '#ffffff', bgEnabled: true, bgColor: '#1e3a8a', bgOpacity: 90 }),
  basic('outline-white', 'ขาวขอบดำ', 'ข้อความของคุณ', { ...font('Sukhumvit Set'), fontSize: 72, color: '#ffffff', ...stroke('#000000', 7) }),
  basic('variety-yellow', 'วาไรตี้ เหลืองขอบแดง', 'สนุกแน่นอน', { ...font('Krungthep'), fontSize: 84, color: '#fff200', ...stroke('#d50000', 8), ...shadow(0, 6, 100, '#000000', 5) }),
  basic('gradient-sunset', 'ไล่สี ชมพู-ส้ม', 'สีสันยามเย็น', { ...font('Chakra Petch'), fontSize: 84, color: '#ff4d9d', ...fade('#ffb300'), ...stroke('#ffffff', 5) }),
  basic('gradient-gold', 'ทองหรู', 'โอกาสพิเศษ', { ...font('Fahkwang'), fontSize: 80, color: '#fff3b0', ...fade('#b8860b'), ...stroke('#3e2a00', 3), ...shadow(12, 2) }),
  basic('neon-pink-soft', 'นีออนชมพู', 'คืนวันศุกร์', { ...font('Bai Jamjuree'), fontSize: 76, color: '#ffe6f7', ...stroke('#ff2bd6', 3), ...shadow(28, 0, 100, '#ff2bd6') }),
  basic('neon-cyan-soft', 'นีออนฟ้า', 'พร้อมลุย', { ...font('Chakra Petch'), fontSize: 76, color: '#e0fbff', ...stroke('#00e5ff', 3), ...shadow(28, 0, 100, '#00e5ff') }),
  basic('shopee-orange', 'ป้ายส้ม Shopee', 'กดตะกร้าเลย', { ...font('Sukhumvit Set'), fontSize: 60, color: '#ffffff', bgEnabled: true, bgColor: '#ee4d2d', bgOpacity: 100, bgRadius: 14, ...flat }, { spot: 'bottom' }),
  basic('red-price', 'ป้ายราคา แดง', 'เพียง 99 บาท', { ...font('Krungthep'), fontSize: 72, color: '#fff200', bgEnabled: true, bgColor: '#d50000', bgOpacity: 100, bgRadius: 40, bgPadding: 36, ...border('#fff200', 5), ...shadow(10, 2, 85) }, { spot: 'bottom' }),
  basic('white-card', 'การ์ดขาว ตัวดำ', 'ข้อมูลสำคัญ', { ...font('Sukhumvit Set'), fontSize: 56, color: '#111111', bgEnabled: true, bgColor: '#ffffff', bgOpacity: 100, bgRadius: 18, ...shadow(20, 6, 45) }),
  basic('outline-box', 'กรอบเส้นขาว', 'บทที่ 1', { ...font('Bai Jamjuree', 'normal'), fontSize: 56, color: '#ffffff', letterSpacing: 4, ...border('#ffffff', 4), bgRadius: 0, bgPadding: 32 }),
  basic('minimal', 'มินิมอล', 'เรียบง่าย', { ...font('Sarabun', 'normal'), fontSize: 54, color: '#ffffff', letterSpacing: 2, ...shadow(10, 1, 55) }),
  basic('handwrite', 'ลายมือน่ารัก', 'สวัสดีวันหยุด', { ...font('Mali'), fontSize: 72, color: '#ffffff', ...stroke('#ff6fa8', 6), ...flat }),
  basic('comic', 'การ์ตูน', 'ตู้ม!', { ...font('Kodchasan'), fontSize: 80, color: '#ffffff', ...fade('#7dd3fc'), ...stroke('#1e3a8a', 8), ...shadow(0, 8, 100, '#1e3a8a') }),
];

const PX = ['fontSize', 'letterSpacing', 'strokeWidth', 'stroke2Width', 'shadowBlur', 'shadowOffsetX', 'shadowOffsetY', 'bgRadius', 'bgPadding', 'boxBorderWidth', 'depthSize', 'glowSize', 'boxShadowBlur', 'boxShadowOffsetX', 'boxShadowOffsetY'];
/** ขยายหรือย่อทุกขนาดในสไตล์เท่ากัน */
export function scaleTitle(style, k) {
  if (k === 1) return style;
  const sized = (o) => Object.fromEntries(Object.entries(o).map(([key, v]) => [key, PX.includes(key) && Number.isFinite(v) ? Math.round(v * k * 10) / 10 : v]));
  return { ...sized(style), ...(style.lines && { lines: style.lines.map((l) => sized(l ?? {})) }) };
}

const BY_ID = new Map(TITLE_TEMPLATES.map((t) => [t.id, t]));
export const templateOf = (id) => BY_ID.get(id);
/** หน้าตาของเทมเพลตบนจอขนาดนี้ · ไม่มีเทมเพลตชื่อนี้ได้ {} */
export const templateStyle = (id, { width, height } = {}) => (BY_ID.has(id) ? scaleTitle(BY_ID.get(id).style, width && height ? Math.min(width, height) / 1080 : 1) : {});

/** ข้อความที่แชตเขียนแค่ชื่อเทมเพลต → ใส่ทุกค่าลงคลิป หน้าตาจึงคงเดิมแม้เทมเพลตเปลี่ยนในเวอร์ชันหลัง */
export function fillTemplate(style, frame) {
  if (!BY_ID.has(style?.template)) return style;
  const { template, ...own } = style;
  return { fontWeight: 'bold', bgEnabled: false, bgColor: '#000000', ...templateStyle(template, frame), ...own, fromTemplate: template };
}

/** ที่วางของข้อความใหม่ · bottom คือที่เดียวกับซับ (ดู defaultLook ใน src/utils/subtitles.ts) */
export function spotOf({ spot, rotation = 0 }, { width, height }) {
  const [top, bottom] = height > width ? [-690 / 1920, 560 / 1920] : [-400 / 1080, 380 / 1080];
  return { posX: 0, posY: Math.round({ top, bottom }[spot] * height) || 0, rotation };
}
