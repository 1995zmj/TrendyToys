'use strict';

// 月潮兑换页共用同一套透明原画，缩略图和放大预览均由预制体缩放。
function icon(defs, body) {
    return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
        <defs>${defs}</defs><g stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`);
}

function gradient(id, colors, x2 = 0, y2 = 1) {
    return `<linearGradient id="${id}" x2="${x2}" y2="${y2}">${colors.map((color, i) =>
        `<stop offset="${i / (colors.length - 1)}" stop-color="${color}"/>`).join('')}</linearGradient>`;
}

function halo(id, color) {
    return `<radialGradient id="${id}"><stop stop-color="${color}"/>
        <stop offset=".38" stop-color="${color}" stop-opacity=".36"/>
        <stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`;
}

function sparkle(x, y, size, light) {
    return `<g transform="translate(${x} ${y}) scale(${size / 20})">
        <circle r="31" fill="url(#${light})"/>
        <path d="M0 -20 Q1 -2 16 0 Q1 2 0 20 Q-1 2 -16 0 Q-1 -2 0 -20" fill="white"/>
    </g>`;
}

const bolt = 'M116 22 L210 22 L151 91 L202 91 L50 233 L101 140 L43 140 Z';
const energy = icon(
    halo('mint', '#3fffe7') +
    gradient('side', ['#43edd0', '#008789', '#006589', '#22ffcc', '#009896']) +
    gradient('face', ['#ffffcf', '#a8ffd6', '#32f5ae', '#00c7bd', '#7fffe3'], .24) +
    gradient('edge', ['#f7fff2', '#61f6d6', '#05a798', '#94ffdf'], .5) +
    gradient('ring', ['#69fbff', '#bcffe2', '#ecff99', '#16edce'], 1, .15),
    `<circle cx="127" cy="127" r="114" fill="url(#mint)" opacity=".53"/>
    <g transform="rotate(-23 128 132)" fill="none">
        <ellipse cx="128" cy="132" rx="116" ry="45" stroke="#26dac4" stroke-width="8" opacity=".4"/>
        <ellipse cx="128" cy="132" rx="116" ry="45" stroke="url(#ring)" stroke-width="3"/>
        <ellipse cx="128" cy="132" rx="103" ry="55" stroke="#74ffd8" opacity=".7" stroke-dasharray="18 5 2 7"/>
    </g>
    <g transform="rotate(-4 128 128)">
        <path d="${bolt}" transform="translate(5 7)" fill="#00798e" stroke="#072d54" stroke-width="6"/>
        <path d="M210 22 L215 29 L160 97 L151 91 Z M202 91 L207 98 L55 240 L50 233 Z
            M43 140 L48 147 H101 V140 Z" fill="url(#side)" stroke="#24d7bb" stroke-width="2"/>
        <path d="${bolt}" fill="url(#edge)" stroke="#b7ffea" stroke-width="3"/>
        <path d="M116 22 L210 22 L187 32 L123 32 L61 131 L43 140 Z" fill="#ffffe3"/>
        <path d="M210 22 L151 91 L131 101 L187 32 Z" fill="#10bca5"/>
        <path d="M151 91 H202 L178 101 H131 Z" fill="#dffff5"/>
        <path d="M202 91 L50 233 L85 187 L178 101 Z" fill="#03b69d"/>
        <path d="M101 140 L50 233 L85 187 L119 131 Z" fill="#a8ffbc"/>
        <path d="M123 32 H187 L131 101 H178 L85 187 L119 131 H61 Z" fill="url(#face)"/>
        <path d="M123 32 L131 101 L61 131 Z M119 131 L131 101 H178 Z" fill="#e8ffd2" opacity=".64"/>
        <path d="M187 32 L131 101 L123 32 Z M119 131 L85 187 L178 101 Z" fill="#00dba9" opacity=".55"/>
        <path d="M122 34 L63 130 L131 101 L178 101 M85 187 L119 131" fill="none" stroke="#e5ffd2" stroke-width="2"/>
        <path d="M110 46 L125 26 L184 26" stroke="#fff" stroke-width="3" fill="none"/>
    </g>
    <g transform="rotate(-23 128 132)">
        <path d="M12 132 C10 202 240 190 244 132 C218 186 32 179 12 132" fill="url(#ring)"/>
        <path d="M14 138 C40 199 239 179 244 131" stroke="#fafff0" stroke-width="2" fill="none"/>
    </g>
    <path d="M51 51 L70 40 L57 62 L42 67 Z M178 192 L200 178 L182 208 L166 219 Z" fill="url(#face)"/>
    <circle cx="77" cy="28" r="3" fill="#daffae"/><circle cx="219" cy="156" r="4" fill="#88f8e3"/>
    ${sparkle(110, 40, 17, 'mint')}${sparkle(221, 93, 13, 'mint')}${sparkle(148, 180, 19, 'mint')}
    ${sparkle(31, 114, 9, 'mint')}${sparkle(52, 203, 8, 'mint')}`);

// 把同一枚星币用于俯视的叠币和前景立币，压缩币面时保留币边厚度。
function starFace() {
    return `<circle r="80" fill="url(#rim)" stroke="#fff2a2" stroke-width="3"/>
        <circle r="70" fill="#c37012" stroke="#ffc956" stroke-width="2"/>
        <circle cy="2" r="65" fill="url(#gold)" stroke="#fff392" stroke-width="2"/>
        <path d="M-56 -45 A72 72 0 0 1 17 -70" stroke="#fffdee" stroke-width="3" fill="none"/>
        <circle r="60" stroke="#b96118" stroke-width="2" fill="none" stroke-dasharray="2 6" opacity=".52"/>
        <path d="M0 -53 L16 -15 L50 0 L16 15 L0 53 L-16 15 L-50 0 L-16 -15 Z"
            fill="url(#star)" stroke="#b65d18" stroke-width="5"/>
        <path d="M0 -53 L16 -15 L50 0 L16 15 L0 53 L-16 15 L-50 0 L-16 -15 Z"
            fill="url(#star)" stroke="#fff8b3" stroke-width="2"/>
        <path d="M0 -52 L0 0 L16 -15 Z M0 0 H49 L16 15 Z M0 0 V52 L-16 15 Z M0 0 H-49 L-16 -15 Z"
            fill="#ef8a14"/>
        <path d="M0 -49 L-15 -14 L-44 -2 L-11 -10 Z M0 0 L-16 15 L-48 0 Z" fill="#fffefa"/>
        <path d="M-35 -35 L-31 -28 L-24 -25 L-31 -22 L-35 -15 L-39 -22 L-46 -25 L-39 -28 Z
            M34 21 L37 27 L43 29 L37 32 L34 38 L31 32 L25 29 L31 27 Z" fill="#fffbcb"/>`;
}

function coinStack(y) {
    const grooves = Array.from({ length: 21 }, (_, i) => {
        const a = (i + 1) * Math.PI / 22;
        return `<path d="M${74 * Math.cos(a)} ${33 * Math.sin(a)}v13"/>`;
    }).join('');
    return `<g transform="translate(93 ${y})">
        <path d="M-75 0 H75 V19 A75 33 0 0 1 -75 19 Z" fill="url(#reed)" stroke="#7b3818" stroke-width="4"/>
        <g stroke="#8c3f13" stroke-width="2" opacity=".68">${grooves}</g>
        <path d="M-74 16 A74 33 0 0 0 74 16" fill="none" stroke="#ffbf43" stroke-width="3"/>
        <g transform="scale(.93 .41)">${starFace()}</g>
    </g>`;
}

const coin = icon(
    halo('sun', '#ffea62') +
    gradient('reed', ['#ffda51', '#e9840d', '#fff88f', '#ffae25', '#a34710', '#7e3515', '#ffd641'], 1, 0) +
    gradient('gold', ['#fff296', '#ffbc26', '#ed810b', '#ffbf23'], .35) +
    gradient('star', ['#fffef9', '#fff3a1', '#ffcf44'], .6) +
    gradient('rim', ['#ffffd2', '#ffe251', '#fff9bd', '#f5a121', '#fff480', '#ffbd33'], .54),
    `<circle cx="127" cy="128" r="123" fill="url(#sun)" opacity=".55"/>
    ${[158, 132, 106, 80].map(coinStack).join('')}
    <g transform="translate(156 142) rotate(18) scale(.91 1)">
        <circle cx="8" cy="5" r="83" stroke="#693020" stroke-width="4" fill="#a85115"/>
        <circle cx="8" cy="5" r="81" fill="url(#reed)" stroke="#ffaf34" stroke-width="2"/>
        <circle cx="6" cy="3" r="81" fill="none" stroke="#ffc94c" stroke-width="5" stroke-dasharray="2 7"/>
        ${starFace()}
    </g>
    ${sparkle(55, 61, 23, 'sun')}${sparkle(207, 55, 26, 'sun')}${sparkle(91, 187, 20, 'sun')}
    ${sparkle(155, 107, 10, 'sun')}${sparkle(44, 210, 9, 'sun')}${sparkle(149, 28, 9, 'sun')}
    <circle cx="79" cy="26" r="3" fill="#fff6a5"/><circle cx="228" cy="202" r="4" fill="#fff6a5"/>`);

function brilliant() {
    return `<path d="M-106 -20 L-70 -69 L-37 -83 H37 L70 -69 L106 -20 L0 103 Z"
        fill="url(#crystal)" stroke="#69e3ff" stroke-width="5"/>
    <path d="M-106 -20 L-70 -69 L-48 -15 Z" fill="#4c94ff"/>
    <path d="M-70 -69 L-37 -83 L-25 -53 L-48 -15 Z" fill="#f1ffff"/>
    <path d="M-37 -83 H37 L25 -53 H-25 Z" fill="url(#ice)"/>
    <path d="M37 -83 L70 -69 L48 -15 L25 -53 Z" fill="#44b9ff"/>
    <path d="M70 -69 L106 -20 L48 -15 Z" fill="url(#violet)"/>
    <path d="M-48 -15 L-25 -53 L0 -14 Z" fill="#66e4ff"/>
    <path d="M-25 -53 H25 L0 -14 Z" fill="#cdffff"/>
    <path d="M0 -14 L25 -53 L48 -15 Z" fill="#299dfa"/>
    <path d="M-106 -20 L-48 -15 L0 103 Z" fill="url(#violet)"/>
    <path d="M-48 -15 L0 -14 V103 Z" fill="url(#ocean)"/>
    <path d="M0 -14 L48 -15 L0 103 Z" fill="url(#crystal)"/>
    <path d="M48 -15 L106 -20 L0 103 Z" fill="url(#abyss)"/>
    <path d="M-106 -20 L-31 27 L-48 -15 Z M0 103 L48 -15 L34 42 Z" fill="#71f8ff" opacity=".86"/>
    <path d="M-48 -15 L0 38 V-14 Z M0 103 L-29 34 L0 63 Z" fill="#3382ff" opacity=".69"/>
    <path d="M-48 -15 L-10 46 L0 103 Z M48 -15 L14 56 L0 103 Z" fill="#b9fcff" opacity=".68"/>
    <path d="M0 -14 L34 20 L48 -15 Z M106 -20 L34 42 L62 30 Z" fill="#889dff"/>
    <path d="M106 -20 L51 7 L48 -15 Z M0 103 L34 42 L62 30 Z" fill="#4848d9"/>
    <path d="M-106 -20 L-70 -69 L-37 -83 H37 L70 -69 L106 -20 L0 103 Z" fill="none" stroke="#adf6ff" stroke-width="2"/>
    <path d="M-103 -20 L0 -14 L103 -20 M-48 -15 L0 101 L48 -15 M-70 -69 L-25 -53 H25 L70 -69"
        fill="none" stroke="#daffff" stroke-width="1.5" opacity=".8"/>
    <path d="M-97 -30 L-70 -69 L-37 -83 L0 -83 M-83 -19 L-45 -15 L-26 -54"
        fill="none" stroke="white" stroke-width="4"/>
    <path d="M-92 -14 L-68 18 L-27 65 Z M28 -77 L-31 -51 L-8 -52 Z" fill="#e7ffff" opacity=".83"/>`;
}

const gem = icon(
    halo('blue', '#49ceff') +
    gradient('crystal', ['#7eeaff', '#1281fa', '#344cd9'], .5) +
    gradient('ocean', ['#13dbff', '#26b2fd', '#2437c7'], 0) +
    gradient('violet', ['#5292ff', '#6451df', '#bb95ff', '#469bff'], .35) +
    gradient('abyss', ['#1958d9', '#111f9d', '#9158ff'], .3) +
    gradient('ice', ['#f2ffff', '#58edff', '#53c5ff'], .6),
    `<circle cx="128" cy="127" r="121" fill="url(#blue)" opacity=".57"/>
    <g transform="translate(124 125) rotate(-8)">${brilliant()}</g>
    <g transform="translate(202 188) rotate(22) scale(.24)">${brilliant()}</g>
    <g transform="translate(41 173) rotate(-22) scale(.14)">${brilliant()}</g>
    ${sparkle(65, 66, 27, 'blue')}${sparkle(219, 84, 12, 'blue')}${sparkle(119, 111, 17, 'blue')}
    ${sparkle(196, 169, 13, 'blue')}${sparkle(72, 211, 12, 'blue')}${sparkle(199, 32, 9, 'blue')}`);

module.exports = { energy, coin, gem };
