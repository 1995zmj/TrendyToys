'use strict';

// 仅供预制体导出。玩偶和收藏卡共用同一只雪绒兔，卡包沿用它的月牙吊坠。
function ramp(id, colors, radial = '') {
    const type = radial ? 'radialGradient' : 'linearGradient';
    const axis = radial || 'x1=".15" x2=".7" y2="1"';
    const stops = colors.split(' ');
    const body = stops.map((color, i) => `<stop offset="${i / (stops.length - 1)}" stop-color="#${color}"/>`).join('');
    return `<${type} id="${id}" ${axis}>${body}</${type}>`;
}

function icon(body, defs = '') {
    return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"
        viewBox="0 0 256 256" stroke-linecap="round" stroke-linejoin="round">
        <defs>
          ${ramp('gold', 'fff9cd f5ab4b fff9bc fffde6 ffba53 e98432 ffe27b')}
          ${ramp('amber', 'fffbd6 fff49d ffc743 e07618')}
          <radialGradient id="aura"><stop stop-color="#fffad2" stop-opacity=".9"/>
            <stop offset="1" stop-color="#ffdfb9" stop-opacity="0"/></radialGradient>
          ${defs}
        </defs>${body}</svg>`);
}

function spark(x, y, r, color = '#fffbd6') {
    return `<g transform="translate(${x} ${y}) scale(${r / 10})">
      <circle r="14" fill="url(#aura)" opacity=".53"/>
      <path fill="${color}" d="M0-10 Q1-1 8 0 Q1 1 0 10 Q-1 1-8 0 Q-1-1 0-10Z"/></g>`;
}

function star(x, y, r) {
    return `<g transform="translate(${x} ${y}) scale(${r / 10})">
      <path d="M0-10 3-3 10-3 5 2 6 9 0 6 -6 9 -5 2 -10-3 -3-3Z" fill="url(#amber)" stroke="#fff8bf"/>
      <path d="M0-9 0 0 -9-3 -3-3Z M0 0 9-3 5 2Z M0 0 -5 8 0 5Z" fill="#fffcea"/></g>`;
}

function moon(x, y, size) {
    return `<g transform="translate(${x} ${y}) scale(${size / 50}) rotate(-16)">
      <path d="M9-47 A50 50 0 1 0 49 18 A38 38 0 1 1 9-47Z" fill="#ad4b38" transform="translate(0 4)"/>
      <path d="M9-47 A50 50 0 1 0 49 18 A38 38 0 1 1 9-47Z" fill="url(#amber)" stroke="#fff9b8" stroke-width="2"/>
      <path d="M-4-42 Q-49-32-39 12 M-30 29 Q-19 40-8 40" fill="none" stroke="#fffbe0" stroke-width="4"/>
      ${star(23, -14, 19)}</g>`;
}

const fur = `
    ${ramp('fur', 'fffef5 fffaf8 fff0f2 fcd9e4 d696bd', 'cx=".41" cy=".31" r=".72"')}
    ${ramp('ear', 'ffe5df ffb3c6 f281a7 ca598a', 'cx=".54" cy=".66" r=".7"')}
    ${ramp('paw', 'fffef7 fff9f1 ffdce3 dd9dba', 'cx=".33" cy=".29" r=".73"')}
    ${ramp('eye', 'fff1c1 b96764 6b3852 382440 25192f', 'cx=".56" cy=".96" r=".75"')}
    ${ramp('silk', 'dfffff 83e8ff 5fbeff 5282e9 5651a8', 'cx=".32" cy=".24" r=".88"')}
    <radialGradient id="blush"><stop stop-color="#ff7796"/>
      <stop offset="1" stop-color="#ff91ac" stop-opacity="0"/></radialGradient>`;

function pair(body) {
    return body + `<g transform="translate(256 0) scale(-1 1)">${body}</g>`;
}

const rabbit = `
    <g fill="url(#fur)" stroke="#d997ab" stroke-width="2">
      <path d="M76 89 C29 53 54 3 79 15 Q102 23 108 76Z"/>
      <path d="M151 74 C149 25 181 2 196 21 C217 43 187 76 176 87Z"/>
      <g fill="url(#ear)" stroke="#ffe6ed" stroke-width="3">
        <path d="M84 76 C60 57 59 23 76 26 Q89 28 96 66Z"/>
        <path d="M161 64 Q172 19 187 29 Q200 38 172 74Z"/>
      </g>
      <ellipse cx="128" cy="186" rx="56" ry="52"/>
      <ellipse cx="128" cy="195" rx="38" ry="36" fill="#fffaf3" stroke="#ffd7d4"/>
      ${pair(`<path d="M87 147 C60 151 52 184 68 191 C78 196 97 193 97 181 Q99 164 87 147Z" fill="url(#paw)"/>
        <path d="M69 174 Q72 179 72 184 M77 174 Q80 179 80 183" fill="none" stroke-width="1.6"/>`)}
      <path d="M49 119 Q47 96 59 88 L55 87 Q60 76 72 74
        C89 56 107 56 120 55 L117 51 Q126 48 136 55 Q144 50 148 52 L145 57
        Q177 58 193 79 Q200 82 202 89 L199 89 Q207 99 207 117 Q213 125 209 132 L206 130
        Q206 142 193 150 L195 152 Q181 161 167 161 Q130 171 87 161
        Q66 160 60 151 L63 151 Q48 142 49 130 L46 132 Q43 125 49 119Z"/>
    </g>
    <path d="M57 40 Q57 30 62 26 M167 33 Q172 24 180 22 M64 94 Q81 65 112 65"
      stroke="white" stroke-width="4" fill="none"/>
    <path d="M128 58 Q123 75 128 91" stroke="#e7c3c6" stroke-dasharray="2 4" stroke-width="1.5" fill="none"/>
    ${pair(`<path d="M55 120 Q53 130 56 135 M59 139 Q60 142 63 144" fill="none" stroke="#ffe9e0" stroke-width="3"/>
      <ellipse cx="76" cy="132" rx="23" ry="14" fill="url(#blush)"/>
      <path d="M70 131l-2 3 M76 131l-2 3" stroke="#fff1da" stroke-width="2"/>
      <path d="M80 102 Q85 97 92 99" fill="none" stroke="#a86770" stroke-width="2.5"/>
      <ellipse cx="91" cy="117" rx="12.4" ry="14.4" fill="#fff8e8"/>
      <ellipse cx="91" cy="116" rx="11.5" ry="13.2" fill="url(#eye)" stroke="#452343" stroke-width="1.4"/>
      <circle cx="87.5" cy="110.4" r="4.1" fill="white"/>
      <circle cx="96" cy="118" r="2.2" fill="#fff7e4"/>
      <path d="M76 143 Q84 149 95 149" fill="none" stroke="#eab6b9" stroke-dasharray="2 4" stroke-width="1.4"/>`)}
    <ellipse cx="128" cy="132" rx="23" ry="15" fill="#fffaf1"/>
    <path d="M119 134 Q123 139 128 132 Q133 139 137 134 M128 132V127" fill="none" stroke="#784156" stroke-width="2.7"/>
    <path d="M122 125 C122 121 134 121 134 125 Q128 135 122 125" fill="#af5f70"/>
    <path d="M124 124H127" stroke="#ffb2be" stroke-width="1.6"/>
    ${pair(`<g transform="translate(0 4) rotate(-22 86 210)">
      <ellipse cx="86" cy="210" rx="27" ry="30" fill="url(#paw)" stroke="#d893ac" stroke-width="2"/>
      <path d="M62 208 Q67 236 89 234" fill="none" stroke="#dc91a8" stroke-dasharray="2 4" stroke-width="1.2"/>
      <ellipse cx="86" cy="215" rx="12" ry="10" fill="url(#ear)"/>
      <g fill="#ff9eb4"><circle cx="74" cy="201" r="4"/><circle cx="86" cy="196" r="4.6"/>
        <circle cx="98" cy="201" r="4"/></g></g>
      <g stroke="#49549e" stroke-width="1.6" fill="url(#silk)">
        <path d="M120 173 Q117 187 105 196 L117 195 L121 202 L129 176Z"/>
        <path d="M127 171 C104 150 95 147 95 168 Q92 191 125 177Z"/>
      </g>
      <path d="M101 166 Q112 165 119 172 Q108 169 103 175Z" fill="#5563ba"/>
      <path d="M99 162 Q102 154 111 162" fill="none" stroke="#d7fbff" stroke-width="3"/>`)}
    <circle cx="128" cy="173" r="10" fill="url(#silk)" stroke="#534e9e" stroke-width="2"/>
    <path d="M128 181V190" stroke="#eba752" stroke-width="3"/>
    ${moon(128, 200, 12)}
    <g transform="rotate(15 181 74)">
      ${star(181, 74, 14)}${spark(193, 65, 7)}</g>`;

const toys = icon(`${rabbit}${spark(38, 77, 10)}${spark(218, 165, 13)}${spark(44, 184, 5)}`, fur);

function stars(count, x, y, w, h) {
    return Array.from({ length: count }, (_, i) => `<circle cx="${x + (i * 43.17) % w}"
        cy="${y + (i * i * 6.73) % h}" r="${.45 + (i % 4) * .3}" fill="white" opacity="${.5 + i % 3 / 5}"/>`).join('');
}

function frame(color, body) {
    return `<rect x="-71" y="-96" width="142" height="196" rx="13" fill="#ab557f" stroke="#4d2364" stroke-width="2"/>
      <rect x="-71" y="-98" width="142" height="194" rx="13" fill="url(#gold)" stroke="#fff3bc" stroke-width="2"/>
      <rect x="-65" y="-92" width="130" height="182" rx="10" fill="url(#${color})" stroke="#945575" stroke-width="1.5"/>
      <path d="M-48-86H48 Q48-75 60-75V73 Q48 73 48 84 H-48 Q-48 73-60 73V-75 Q-48-75-48-86Z"
        fill="none" stroke="#fff9ca" stroke-width="1.7"/>${body}`;
}

const cards = icon(`
    <g transform="translate(106 126) rotate(-15)">${frame('back', stars(48, -62, -85, 123, 169) + spark(-48, -60, 12))}</g>
    <g transform="translate(147 128) rotate(10)">
      ${frame('front', stars(80, -61, -87, 122, 168))}
      <path d="M-63-36 L-9-91 H22 L-63-6Z M64 28 L4 89 H20 L64 45Z" fill="white" opacity=".23"/>
      <circle cy="-4" r="54" fill="none" stroke="#fff4c9" stroke-dasharray="2 4" stroke-width="2"/>
      <g transform="translate(-87 -96) scale(.68)">${rabbit}</g>
      ${spark(47, -44, 9)}${spark(-53, -26, 6)}
      <path d="M-58 66 Q0 43 58 66 L43 82 H-43Z" fill="#6138a3" stroke="url(#gold)" stroke-width="2"/>
      ${star(-26, 69, 9)}${star(0, 65, 12)}${star(26, 69, 9)}
      ${spark(-68, -79, 14)}${spark(70, 62, 12)}
    </g>${spark(27, 124, 10)}${spark(211, 211, 6)}`,
    fur + ramp('back', '6e51d4 cbb1ff 7d45bc 4f2a8d') +
    ramp('front', 'fffdda fff5d4 ffaadf b680ed 6536ab', 'cx=".51" cy=".45" r=".62"'));

function seal(y) {
    const folds = Array.from({ length: 26 }, (_, i) => `<path d="M${i * 6 - 75} 2v13" stroke="#62305b" stroke-width="2" opacity=".46"/>`).join('');
    return `<g transform="translate(0 ${y})">
      <rect x="-79" width="158" height="17" rx="3" fill="url(#gold)" stroke="#fffbc4" stroke-width="2"/>
      ${folds}<path d="M-77 4H77 M-77 13H77" stroke="#fffafa" opacity=".65"/></g>`;
}

const packs = icon(`
    <g transform="translate(128 128) rotate(-10)">
      <path d="M-79-98 H79 Q69-1 79 98 H-79 Q-69 0-79-98Z" fill="url(#foil)" stroke="#d6c5ff" stroke-width="2"/>
      <path d="M-71-85 Q-64 0-71 85 L-56 78 Q-49 0-56-78Z M71-85 Q64 0 71 85 L57 78 Q48 0 57-78Z" fill="#321c79" opacity=".47"/>
      <path d="M-73-85 L-54-76 H54 L73-85 M-73 85 L-54 76 H54 L73 85" fill="none" stroke="url(#gold)" stroke-width="4"/>
      <path d="M-63-71 V71 M63-71 V71" stroke="#ffdfa5" stroke-width="1.8"/>
      <path d="M-70-74 Q-64 0-70 62 M70-47 Q65 0 70 74" stroke="#dfedff" opacity=".6" stroke-width="2" fill="none"/>
      ${stars(100, -60, -73, 120, 146)}
      <circle r="52" fill="url(#night)" stroke="url(#gold)" stroke-width="3"/>
      <circle r="46" fill="none" stroke="#c4ebff" stroke-dasharray="1 5" stroke-width="1.5"/>
      <ellipse rx="72" ry="19" transform="rotate(-25)" stroke="#ffe694" fill="none" stroke-width="2.5"/>
      <circle r="40" fill="url(#night)"/>${moon(0, 1, 35)}
      ${star(0, -61, 9)}${star(0, 61, 9)}${spark(-42, -25, 9)}${spark(44, 29, 11)}
      <path d="M-75-80 L-52-61 -36-37 -72-62Z M76 56 L33 75 71 66Z" fill="white" opacity=".2"/>
      ${seal(-102)}${seal(85)}
      ${spark(-75, -82, 14)}${spark(64, 87, 11)}
    </g>${spark(29, 171, 11)}${spark(220, 77, 12)}${spark(225, 102, 5)}`,
    ramp('foil', '56d6ff 7e8cf9 333386 3d2489 864bd5 53329c b4b9ff') +
    ramp('night', 'e58dff 7e51db 3949ad 171961', 'cx=".48" cy=".52" r=".55"'));

module.exports = { toys, cards, packs };
