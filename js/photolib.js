// The pose and outfit library, built one reviewed photo at a time. Every entry is made from a photo the player
// went through in the chat (answers in audits/truth.json) and names it by the SHA-1 of the original file; the
// photos themselves stay out of the repo. Poses use the conventions of poses.js, outfits the builders of outfits.js.

const A2 = { sha1: 'b8d54465b25f87fb3b7d0ec3d4941690487859b0', name: 'ảnh 2: áo dài hồng ngồi bậc thang đá đọc sách' };

export const PHOTO_POSES = [
  {
    id: 'a2-doc-sach', from: A2, name: 'Ngồi bậc đọc sách', yawOffset: 0, seat: true, hipsDrop: 0.36, gaze: 'down', lookCamera: false, expr: { eyes: 'closed' },
    // the book well out on the thighs and tipped up only a little, so the page being turned rises in front of her
    // rather than into her waist; the page is lifted by its upper outer corner
    props: [{ at: 'lap', item: 'openBook', along: 0.68, lift: 0.1, tilt: 30, held: 0.72 }],
    // sitting upright on a step, knees together; the legs eased out down the steps rather than folded square,
    // the near (left) leg longer with the toes pointed; the head bowed a little toward the page
    joints: { thighL: [-90, 0, 2], thighR: [-93, 0, -2], shinL: [50, 0, 0], shinR: [64, 0, 0], footL: [-24, 0, 0], footR: [-14, 0, 0], spine: [5, 0, 0], neck: [8, 0, 0], head: [12, 0, 0], upperArmL: [-36, 0, 10], upperArmR: [-30, 0, -12], foreArmL: [-95, 0, 0], foreArmR: [-80, 0, 0] },
    // the right hand holds the book up from below, flat under the right cover 6 cm in from its edge, the cover
    // resting on the palm (a hand whose fingers cannot bend, as on the Grab3D models, cannot pinch an edge); the
    // right elbow hangs by her side. The left lifts the page by its corner, its elbow eased forward and out just
    // enough to keep the wrist clear of her waist
    contacts: [{ hand: 'R', at: 'book:under:R:0.06:-0.15', grip: 0, elbow: [-0.25, -1, -0.1] }, { hand: 'L', at: 'book:turn', grip: 0.6, avoid: 'R', elbow: [0.2, -1, -0.15] }],
    guide: ['Ngồi trên bậc đá, lưng thẳng, hai gối khép. Đừng gập chân vuông góc: duỗi chân xuống các bậc dưới, chân gần máy duỗi dài hơn, mũi chân hơi duỗi.', 'Tay phải đỡ cuốn sách mở từ dưới bìa, tay trái nâng góc trên của trang đang lật.', 'Cúi nhẹ đầu nhìn trang sách, mắt khép hờ; người xoay 3/4 về một bên.'],
    best: 'Áo dài, bậc thang đá, nắng xuyên lá',
  },
];

export const PHOTO_OUTFITS = [
  {
    id: 'a2-aodai-hong', from: A2, name: 'Áo dài cổ điển hồng', desc: 'Áo dài cổ cao tay dài, lụa hồng hoa chìm; quần lụa trắng ống rộng phủ nửa bàn chân; mấn hồng; guốc hồng',
    build: 'aodai', fabric: 'jacquard', colors: ['#ed8794', '#f4b3bd'], pantsColor: '#f4f1ea', hat: 'khanvan', hatColor: '#f2b8c8', shoes: 'guoc', shoeColor: '#f0a3b6',
  },
];
