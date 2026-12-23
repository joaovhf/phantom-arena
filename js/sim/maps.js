// Example rooms used by tests, the simulator mode and the tutorial.
const W = (id, a, b, doors = [], h = 2.6, t = 0.12) => ({ id, a, b, h, t, doors });
export const SAMPLE_MAPS = {
  apartamento: { v: 1, name: 'Apartamento', // two rooms joined by a 0.8 m door
    walls: [W('n', [-2.6, -7], [2.6, -7]), W('e', [2.6, -7], [2.6, 2]), W('s', [2.6, 2], [-2.6, 2]), W('o', [-2.6, 2], [-2.6, -7]),
      W('meio', [-2.6, -2.4], [2.6, -2.4], [{ s: 3.4, w: 0.8, h: 2.1 }])],
    boxes: [{ id: 'mesa', x: -0.9, z: -4.6, yaw: 0.25, w: 1.4, d: 0.8, h: 0.95, kind: 'mesa' }, { id: 'sofa', x: -1.95, z: -0.6, yaw: 0, w: 0.85, d: 1.9, h: 0.85, kind: 'sofa' },
      { id: 'coluna', x: 0.4, z: -0.7, yaw: 0, w: 0.4, d: 0.4, h: 2.6, kind: 'coluna' }, { id: 'armario', x: 2.2, z: -6.1, yaw: 0, w: 0.6, d: 1.2, h: 2.0, kind: 'armario' }],
    bounds: [[-2.6, -7], [2.6, -7], [2.6, 2], [-2.6, 2]] },
  galpao: { v: 1, name: 'Galpão',
    walls: [W('n', [-7, -12], [7, -12], [], 3.5), W('e', [7, -12], [7, 2.5], [], 3.5), W('s', [7, 2.5], [-7, 2.5], [], 3.5), W('o', [-7, 2.5], [-7, -12], [], 3.5),
      W('div', [-7, -6], [1.5, -6], [{ s: 1.2, w: 0.9, h: 2.1 }, { s: 5.6, w: 0.9, h: 2.1 }], 2.8), W('div2', [1.5, -6], [1.5, -9], [], 2.8)],
    boxes: [{ id: 'cx1', x: -3.2, z: -2.6, yaw: 0.4, w: 1.6, d: 1.0, h: 1.1, kind: 'movel' }, { id: 'cx2', x: 3.4, z: -3.6, yaw: -0.3, w: 1.2, d: 1.2, h: 1.3, kind: 'movel' },
      { id: 'c1', x: 0, z: -1.2, yaw: 0, w: 0.5, d: 0.5, h: 3.5, kind: 'coluna' }, { id: 'c2', x: 4.6, z: -8.2, yaw: 0.78, w: 0.5, d: 0.5, h: 3.5, kind: 'coluna' },
      { id: 'mesa', x: -4.4, z: -9.4, yaw: 0, w: 2.0, d: 0.9, h: 0.95, kind: 'mesa' }, { id: 'arm', x: 0.4, z: -11.3, yaw: 0, w: 1.6, d: 0.6, h: 2.0, kind: 'armario' }],
    bounds: [[-7, -12], [7, -12], [7, 2.5], [-7, 2.5]] },
  sala: { v: 1, name: 'Sala pequena',
    walls: [W('n', [-1.6, -2.6], [1.6, -2.6]), W('e', [1.6, -2.6], [1.6, 0.7], [{ s: 0.5, w: 0.7, h: 2.1 }]), W('s', [1.6, 0.7], [-1.6, 0.7]), W('o', [-1.6, 0.7], [-1.6, -2.6])],
    boxes: [{ id: 'mesinha', x: -0.7, z: -1.5, yaw: 0, w: 0.8, d: 0.5, h: 0.9, kind: 'mesa' }], bounds: null },
  vazio: { v: 1, name: 'Área livre', walls: [], boxes: [], bounds: null },
};
