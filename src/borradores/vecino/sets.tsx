// Sets 3D del reel "El vecino del 4B": fachada del edificio (día/noche) con el balcón 4B lleno de
// plantas y el edificio de enfrente con la ventana del narrador; pasillo del piso 4 con la puerta 4B
// que se abre; el depa 4B (paraíso de niños); escalera en zigzag; azotea de noche; luces por escena
// y props chicos (binoculares, libreta, regadera, caja de jugo, bolsa de pan).
// Estilo: juguete 3D limpio y un poco realista (como la referencia DgnUHfCx-Le): primitivas con
// aristas redondeadas, colores saturados pero limpios, texturas simples dibujadas en canvas.
// Animación 100 % determinista: solo props y useCurrentFrame() (azar con semilla, nada de Math.random).
// Convención: base en y = 0, abierto/mirando hacia +Z. Unidades ≈ metros (personajes ≈ 1.75 de alto).
import React, {useMemo} from 'react';
import {useCurrentFrame} from 'remotion';
import * as THREE from 'three';

export type V3 = [number, number, number];

// ============================================================
// utilidades
// ============================================================
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** PRNG con semilla (mulberry32). */
const rng = (semilla: number) => {
	let a = semilla >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
};

const mezcla = (a: string, b: string, t: number) => `#${new THREE.Color(a).lerp(new THREE.Color(b), clamp01(t)).getHexString()}`;

const lienzo = (w: number, h: number, dibujar: (ctx: CanvasRenderingContext2D) => void) => {
	const c = document.createElement('canvas');
	c.width = w;
	c.height = h;
	dibujar(c.getContext('2d')!);
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	t.anisotropy = 8;
	return t;
};

const cacheTex = new Map<string, THREE.Texture>();
const texFija = (clave: string, crear: () => THREE.Texture) => {
	let t = cacheTex.get(clave);
	if (!t) {
		t = crear();
		cacheTex.set(clave, t);
	}
	return t;
};
const texRepetida = (clave: string, rx: number, ry: number, crear: () => THREE.Texture) =>
	texFija(`${clave}|${rx}|${ry}`, () => {
		const t = crear();
		t.wrapS = THREE.RepeatWrapping;
		t.wrapT = THREE.RepeatWrapping;
		t.repeat.set(rx, ry);
		return t;
	});

const cacheGeo = new Map<string, THREE.BufferGeometry>();
const geo = <T extends THREE.BufferGeometry>(clave: string, crear: () => T): T => {
	let g = cacheGeo.get(clave);
	if (!g) {
		g = crear();
		cacheGeo.set(clave, g);
	}
	return g as T;
};
const G = {
	caja: () => geo('caja', () => new THREE.BoxGeometry(1, 1, 1)),
	cil: (seg = 20) => geo(`cil${seg}`, () => new THREE.CylinderGeometry(0.5, 0.5, 1, seg)),
	cono: (arriba: number, seg = 20) => geo(`cono${arriba}|${seg}`, () => new THREE.CylinderGeometry(arriba * 0.5, 0.5, 1, seg)),
	esfera: (seg = 18) => geo(`esf${seg}`, () => new THREE.SphereGeometry(0.5, seg, Math.round(seg * 0.75))),
	redonda: (w: number, h: number, d: number, r: number) => geo(`rb${w}|${h}|${d}|${r}`, () => cajaRedonda(w, h, d, r)),
	toro: (r: number, tubo: number, arco = Math.PI * 2) => geo(`toro${r}|${tubo}|${arco}`, () => new THREE.TorusGeometry(r, tubo, 8, 20, arco)),
	plano: () => geo('plano', () => new THREE.PlaneGeometry(1, 1)),
};

/** Caja con aristas redondeadas (esquinas esféricas, normales suaves). */
function cajaRedonda(w: number, h: number, d: number, radio: number, k = 3) {
	const r = Math.max(0.0001, Math.min(radio, w / 2, h / 2, d / 2) * 0.999);
	const N = 2 * k + 1;
	const g = new THREE.BoxGeometry(1, 1, 1, N, N, N);
	const pos = g.attributes.position;
	const nor = g.attributes.normal;
	const mitad = [w / 2, h / 2, d / 2];
	const remap = (t: number, m: number) => {
		const j = Math.round((t + 0.5) * N);
		if (j <= k) return -m + r * (j / k);
		return m - r + r * ((j - k - 1) / k);
	};
	const v = new THREE.Vector3();
	const n = new THREE.Vector3();
	for (let i = 0; i < pos.count; i++) {
		const p = [remap(pos.getX(i), mitad[0]), remap(pos.getY(i), mitad[1]), remap(pos.getZ(i), mitad[2])];
		const dentro = p.map((c, a) => Math.max(-(mitad[a] - r), Math.min(mitad[a] - r, c)));
		n.set(p[0] - dentro[0], p[1] - dentro[1], p[2] - dentro[2]);
		if (n.lengthSq() > 1e-12) {
			n.normalize();
			v.set(dentro[0], dentro[1], dentro[2]).addScaledVector(n, r);
			pos.setXYZ(i, v.x, v.y, v.z);
			nor.setXYZ(i, n.x, n.y, n.z);
		} else pos.setXYZ(i, p[0], p[1], p[2]);
	}
	pos.needsUpdate = true;
	return g;
}

type OpcMat = {r?: number; m?: number; e?: string; ei?: number; lado?: THREE.Side; o?: number; tm?: boolean};
const cacheMat = new Map<string, THREE.Material>();
const mat = (color: string, o: OpcMat = {}) => {
	const clave = `${color}|${JSON.stringify(o)}`;
	let m = cacheMat.get(clave);
	if (!m) {
		m = new THREE.MeshStandardMaterial({
			color,
			roughness: o.r ?? 0.7,
			metalness: o.m ?? 0,
			emissive: new THREE.Color(o.e ?? '#000000'),
			emissiveIntensity: o.ei ?? 0,
			side: o.lado ?? THREE.FrontSide,
			transparent: o.o !== undefined,
			opacity: o.o ?? 1,
			depthWrite: o.o === undefined,
			toneMapped: o.tm ?? true,
		});
		cacheMat.set(clave, m);
	}
	return m;
};
/** Material con textura (y opcionalmente brillo propio con la misma textura). */
const matMapa = (clave: string, tex: () => THREE.Texture, o: {r?: number; ei?: number; color?: string; tm?: boolean; lado?: THREE.Side} = {}) => {
	const k = `map|${clave}|${JSON.stringify(o)}`;
	let m = cacheMat.get(k);
	if (!m) {
		const t = tex();
		m = new THREE.MeshStandardMaterial({
			map: t,
			color: o.color ?? '#ffffff',
			roughness: o.r ?? 0.8,
			emissive: new THREE.Color(o.ei ? '#ffffff' : '#000000'),
			emissiveMap: o.ei ? t : null,
			emissiveIntensity: o.ei ?? 0,
			toneMapped: o.tm ?? true,
			side: o.lado ?? THREE.FrontSide,
		});
		cacheMat.set(k, m);
	}
	return m;
};

const B: React.FC<{p: V3; s: V3; c?: string; m?: THREE.Material; rot?: V3; o?: OpcMat; sombra?: boolean}> = ({p, s, c = '#cccccc', m, rot, o, sombra = true}) => (
	<mesh geometry={G.caja()} material={m ?? mat(c, o)} position={p} scale={s} rotation={rot} castShadow={sombra} receiveShadow />
);
const R: React.FC<{p: V3; s: V3; r?: number; c?: string; m?: THREE.Material; rot?: V3; o?: OpcMat; sombra?: boolean}> = ({p, s, r = 0.02, c = '#cccccc', m, rot, o, sombra = true}) => (
	<mesh geometry={G.redonda(s[0], s[1], s[2], r)} material={m ?? mat(c, o)} position={p} rotation={rot} castShadow={sombra} receiveShadow />
);
/** Cilindro con la base en p (crece hacia +Y en su espacio local). */
const Cil: React.FC<{p: V3; r: number; h: number; c?: string; m?: THREE.Material; seg?: number; rot?: V3; o?: OpcMat; sombra?: boolean; arriba?: number}> = ({
	p,
	r,
	h,
	c = '#cccccc',
	m,
	seg = 20,
	rot,
	o,
	sombra = true,
	arriba,
}) => (
	<group position={p} rotation={rot}>
		<mesh geometry={arriba === undefined ? G.cil(seg) : G.cono(arriba, seg)} material={m ?? mat(c, o)} position={[0, h / 2, 0]} scale={[r * 2, h, r * 2]} castShadow={sombra} receiveShadow />
	</group>
);
const Esf: React.FC<{p: V3; r: number | V3; c?: string; m?: THREE.Material; seg?: number; o?: OpcMat; sombra?: boolean}> = ({p, r, c = '#cccccc', m, seg = 16, o, sombra = true}) => (
	<mesh
		geometry={G.esfera(seg)}
		material={m ?? mat(c, o)}
		position={p}
		scale={typeof r === 'number' ? [r * 2, r * 2, r * 2] : [r[0] * 2, r[1] * 2, r[2] * 2]}
		castShadow={sombra}
		receiveShadow
	/>
);
const ARRIBA = new THREE.Vector3(0, 1, 0);
/** Cilindro delgado entre dos puntos (barandales, cuerdas, antenas). */
const Palo: React.FC<{a: V3; b: V3; r: number; m?: THREE.Material; c?: string; seg?: number; sombra?: boolean}> = ({a, b, r, m, c = '#888888', seg = 8, sombra = true}) => {
	const va = new THREE.Vector3(...a);
	const vb = new THREE.Vector3(...b);
	const d = vb.clone().sub(va);
	const largo = d.length();
	const q = new THREE.Quaternion().setFromUnitVectors(ARRIBA, d.normalize());
	const medio = va.add(vb).multiplyScalar(0.5);
	return <mesh geometry={G.cil(seg)} material={m ?? mat(c)} position={[medio.x, medio.y, medio.z]} quaternion={[q.x, q.y, q.z, q.w]} scale={[r * 2, largo, r * 2]} castShadow={sombra} />;
};
/** Plano con textura (para letreros, etiquetas, pantallas). */
const Lamina: React.FC<{p: V3; s: [number, number]; m: THREE.Material; rot?: V3}> = ({p, s, m, rot}) => (
	<mesh geometry={G.plano()} material={m} position={p} rotation={rot} scale={[s[0], s[1], 1]} receiveShadow />
);

type Inst = {p: V3; s: V3; r?: V3};
/** Muchas cajas iguales en una sola llamada (InstancedMesh creado en memo, sin efectos). */
const Instancias: React.FC<{items: Inst[]; m: THREE.Material; g?: THREE.BufferGeometry; sombra?: boolean}> = ({items, m, g, sombra = true}) => {
	const obj = useMemo(() => {
		const im = new THREE.InstancedMesh(g ?? G.caja(), m, Math.max(1, items.length));
		const o = new THREE.Object3D();
		items.forEach((it, i) => {
			o.position.set(...it.p);
			o.scale.set(...it.s);
			o.rotation.set(...(it.r ?? [0, 0, 0]));
			o.updateMatrix();
			im.setMatrixAt(i, o.matrix);
		});
		im.count = items.length;
		im.castShadow = sombra;
		im.receiveShadow = true;
		im.instanceMatrix.needsUpdate = true;
		im.computeBoundingSphere();
		return im;
	}, [items, m, g, sombra]);
	return <primitive object={obj} />;
};

const FUENTE = '"Arial Black", Arial, Helvetica, "DejaVu Sans", sans-serif';
const FUENTE_N = 'Arial, Helvetica, "DejaVu Sans", sans-serif';

/** Material mutable (uno por instancia del componente) para lo que cambia por cuadro. */
const useMatVivo = (crear: () => THREE.MeshStandardMaterial) => useMemo(crear, []); // eslint-disable-line react-hooks/exhaustive-deps

// ============================================================
// texturas
// ============================================================
const texRuido = (ctx: CanvasRenderingContext2D, w: number, h: number, semilla: number, n: number, alfa: number) => {
	const r = rng(semilla);
	for (let i = 0; i < n; i++) {
		ctx.fillStyle = r() < 0.5 ? `rgba(0,0,0,${alfa})` : `rgba(255,255,255,${alfa})`;
		ctx.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 2);
	}
};

const texBaldosa = (clave: string, rx: number, ry: number, a: string, b: string, linea: string) =>
	texRepetida(`baldosa|${clave}|${a}|${b}`, rx, ry, () =>
		lienzo(256, 256, (ctx) => {
			ctx.fillStyle = a;
			ctx.fillRect(0, 0, 256, 256);
			ctx.fillStyle = b;
			ctx.fillRect(0, 0, 128, 128);
			ctx.fillRect(128, 128, 128, 128);
			texRuido(ctx, 256, 256, 7, 900, 0.05);
			ctx.strokeStyle = linea;
			ctx.lineWidth = 4;
			ctx.strokeRect(0, 0, 128, 128);
			ctx.strokeRect(128, 0, 128, 128);
			ctx.strokeRect(0, 128, 128, 128);
			ctx.strokeRect(128, 128, 128, 128);
		}),
	);

const texBanqueta = (rx: number, ry: number) =>
	texRepetida('banqueta', rx, ry, () =>
		lienzo(256, 256, (ctx) => {
			ctx.fillStyle = '#c9ccd1';
			ctx.fillRect(0, 0, 256, 256);
			texRuido(ctx, 256, 256, 3, 1400, 0.06);
			ctx.strokeStyle = '#9fa4ab';
			ctx.lineWidth = 5;
			ctx.strokeRect(0, 0, 256, 256);
			ctx.beginPath();
			ctx.moveTo(128, 0);
			ctx.lineTo(128, 256);
			ctx.moveTo(0, 128);
			ctx.lineTo(256, 128);
			ctx.lineWidth = 2;
			ctx.stroke();
		}),
	);

const texAsfalto = (rx: number, ry: number) =>
	texRepetida('asfalto', rx, ry, () =>
		lienzo(256, 256, (ctx) => {
			ctx.fillStyle = '#50555e';
			ctx.fillRect(0, 0, 256, 256);
			texRuido(ctx, 256, 256, 11, 2500, 0.07);
		}),
	);

const texMadera = (rx: number, ry: number) =>
	texRepetida('madera', rx, ry, () =>
		lienzo(512, 512, (ctx) => {
			const r = rng(21);
			const tonos = ['#c08a5a', '#b37d4e', '#c99563', '#a97446'];
			for (let fila = 0; fila < 8; fila++) {
				let x = -r() * 200;
				while (x < 512) {
					const largo = 160 + r() * 200;
					ctx.fillStyle = tonos[Math.floor(r() * tonos.length)];
					ctx.fillRect(x, fila * 64, largo, 64);
					ctx.fillStyle = 'rgba(70,40,20,0.35)';
					ctx.fillRect(x, fila * 64, 3, 64);
					x += largo;
				}
				ctx.fillStyle = 'rgba(70,40,20,0.4)';
				ctx.fillRect(0, fila * 64, 512, 3);
			}
			texRuido(ctx, 512, 512, 5, 1500, 0.04);
		}),
	);

const texTapiz = (rx: number, ry: number) =>
	texRepetida('tapiz', rx, ry, () =>
		lienzo(128, 128, (ctx) => {
			ctx.fillStyle = '#a9d8c8';
			ctx.fillRect(0, 0, 128, 128);
			ctx.fillStyle = '#97cbb9';
			ctx.fillRect(0, 0, 32, 128);
			ctx.fillRect(64, 0, 32, 128);
			ctx.fillStyle = 'rgba(255,255,255,0.55)';
			for (let y = 16; y < 128; y += 32) {
				ctx.beginPath();
				ctx.arc(48, y, 4, 0, Math.PI * 2);
				ctx.arc(112, y + 16, 4, 0, Math.PI * 2);
				ctx.fill();
			}
		}),
	);

const texImperme = (rx: number, ry: number) =>
	texRepetida('imperme', rx, ry, () =>
		lienzo(256, 256, (ctx) => {
			ctx.fillStyle = '#c96a4f';
			ctx.fillRect(0, 0, 256, 256);
			texRuido(ctx, 256, 256, 17, 2600, 0.07);
			ctx.strokeStyle = 'rgba(80,25,15,0.45)';
			ctx.lineWidth = 3;
			ctx.strokeRect(0, 0, 256, 256);
			ctx.beginPath();
			ctx.moveTo(0, 128);
			ctx.lineTo(256, 128);
			ctx.stroke();
		}),
	);

const texCielo = (noche: boolean) =>
	texFija(`cielo${noche}`, () =>
		lienzo(16, 256, (ctx) => {
			const g = ctx.createLinearGradient(0, 0, 0, 256);
			if (noche) {
				g.addColorStop(0, '#060a24');
				g.addColorStop(0.42, '#121c48');
				g.addColorStop(0.5, '#28366e');
				g.addColorStop(1, '#0a0f26');
			} else {
				g.addColorStop(0, '#3f8fe6');
				g.addColorStop(0.4, '#7cb9f2');
				g.addColorStop(0.5, '#cfe8fb');
				g.addColorStop(1, '#a9c6dc');
			}
			ctx.fillStyle = g;
			ctx.fillRect(0, 0, 16, 256);
		}),
	);

/** Letrero de texto (fondo, texto y opcionalmente marco). */
const texLetrero = (texto: string, o: {w?: number; h?: number; fondo: string; tinta: string; marco?: string; tam?: number; sub?: string; fuente?: string}) =>
	texFija(`letrero|${texto}|${JSON.stringify(o)}`, () => {
		const w = o.w ?? 256;
		const h = o.h ?? 128;
		return lienzo(w, h, (ctx) => {
			ctx.fillStyle = o.fondo;
			ctx.fillRect(0, 0, w, h);
			if (o.marco) {
				ctx.strokeStyle = o.marco;
				ctx.lineWidth = Math.max(4, w * 0.03);
				ctx.strokeRect(ctx.lineWidth / 2 + 4, ctx.lineWidth / 2 + 4, w - ctx.lineWidth - 8, h - ctx.lineWidth - 8);
			}
			ctx.fillStyle = o.tinta;
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.font = `${o.tam ?? Math.round(h * 0.62)}px ${o.fuente ?? FUENTE}`;
			ctx.fillText(texto, w / 2, o.sub ? h * 0.42 : h / 2 + h * 0.03);
			if (o.sub) {
				ctx.font = `bold ${Math.round(h * 0.16)}px ${FUENTE_N}`;
				ctx.fillText(o.sub, w / 2, h * 0.82);
			}
		});
	});

const texVentanasCiudad = (variante: number) =>
	texFija(`ciudad${variante}`, () =>
		lienzo(128, 256, (ctx) => {
			const r = rng(100 + variante);
			ctx.fillStyle = ['#1c2240', '#222a4a', '#191d33', '#262d50'][variante % 4];
			ctx.fillRect(0, 0, 128, 256);
			for (let y = 8; y < 250; y += 16) {
				for (let x = 6; x < 124; x += 14) {
					const p = r();
					ctx.fillStyle = p < 0.32 ? (r() < 0.7 ? '#ffd27a' : '#bfe3ff') : 'rgba(0,0,0,0.25)';
					ctx.fillRect(x, y, 8, 9);
				}
			}
		}),
	);

const texPantallaJuego = () =>
	texFija('pantallaJuego', () =>
		lienzo(512, 300, (ctx) => {
			const g = ctx.createLinearGradient(0, 0, 0, 300);
			g.addColorStop(0, '#5ec8ff');
			g.addColorStop(1, '#c7f0ff');
			ctx.fillStyle = g;
			ctx.fillRect(0, 0, 512, 300);
			ctx.fillStyle = '#ffffff';
			[
				[80, 60],
				[330, 40],
			].forEach(([x, y]) => {
				ctx.beginPath();
				ctx.arc(x, y, 22, 0, Math.PI * 2);
				ctx.arc(x + 26, y - 8, 26, 0, Math.PI * 2);
				ctx.arc(x + 54, y, 20, 0, Math.PI * 2);
				ctx.fill();
			});
			ctx.fillStyle = '#3fbf3f';
			ctx.fillRect(0, 230, 512, 70);
			ctx.fillStyle = '#8a5a2b';
			ctx.fillRect(0, 252, 512, 48);
			ctx.fillStyle = '#c8733a';
			for (let x = 140; x < 260; x += 30) ctx.fillRect(x, 140, 28, 28);
			ctx.fillStyle = '#ffd400';
			ctx.fillRect(200, 140, 28, 28);
			for (let i = 0; i < 4; i++) {
				ctx.beginPath();
				ctx.arc(320 + i * 34, 190, 9, 0, Math.PI * 2);
				ctx.fill();
			}
			ctx.fillStyle = '#e53935';
			ctx.fillRect(90, 182, 30, 30);
			ctx.fillStyle = '#ffe0b2';
			ctx.fillRect(94, 158, 22, 24);
			ctx.fillStyle = '#2e7d32';
			ctx.fillRect(420, 170, 40, 60);
			ctx.fillStyle = '#ffffff';
			ctx.font = `30px ${FUENTE}`;
			ctx.textAlign = 'left';
			ctx.fillText('NIVEL 99', 18, 36);
			ctx.textAlign = 'right';
			ctx.fillText('★ 999', 494, 36);
		}),
	);

const texCobija = () =>
	texRepetida('cobija', 2, 2, () =>
		lienzo(128, 128, (ctx) => {
			ctx.fillStyle = '#5b6ee1';
			ctx.fillRect(0, 0, 128, 128);
			ctx.fillStyle = '#7d8df0';
			ctx.fillRect(0, 0, 64, 64);
			ctx.fillRect(64, 64, 64, 64);
			ctx.fillStyle = '#ffd54f';
			ctx.font = `40px ${FUENTE}`;
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.fillText('★', 32, 34);
			ctx.fillText('★', 96, 98);
		}),
	);

// ============================================================
// cielo (día ↔ noche)
// ============================================================
export type CieloProps = {noche?: number; nubes?: boolean; radio?: number; luna?: V3};
/** Domo de cielo con degradado, nubes de juguete (día) y estrellas + luna (noche). Ignora la niebla. */
export const Cielo: React.FC<CieloProps> = ({noche = 0, nubes = true, radio = 150, luna = [-38, 58, -120]}) => {
	const n = clamp01(noche);
	const matDia = useMemo(() => new THREE.MeshBasicMaterial({map: texCielo(false), side: THREE.BackSide, fog: false, toneMapped: false, depthWrite: false}), []);
	const matNoche = useMatVivo(
		() => new THREE.MeshStandardMaterial({map: texCielo(true), side: THREE.BackSide, fog: false, toneMapped: false, depthWrite: false, transparent: true}),
	);
	matNoche.opacity = n;
	// el estándar con emisivo = mapa, para que no lo afecte la luz
	matNoche.emissive.set('#ffffff');
	matNoche.emissiveMap = matNoche.map;
	matNoche.color.set('#000000');
	const matNube = useMatVivo(() => new THREE.MeshStandardMaterial({color: '#ffffff', roughness: 1, emissive: '#dfeeff', emissiveIntensity: 0.45, transparent: true, fog: false}));
	matNube.opacity = 1 - n;
	const matEstrella = useMemo(() => new THREE.PointsMaterial({color: '#ffffff', size: 3, sizeAttenuation: false, transparent: true, fog: false, toneMapped: false}), []);
	matEstrella.opacity = n;
	const matLuna = useMemo(() => new THREE.MeshBasicMaterial({color: '#fff3cf', transparent: true, fog: false, toneMapped: false}), []);
	matLuna.opacity = n;
	const matHalo = useMemo(() => new THREE.MeshBasicMaterial({color: '#9fb4ff', transparent: true, fog: false, toneMapped: false, depthWrite: false}), []);
	matHalo.opacity = 0.18 * n;
	const estrellas = useMemo(() => {
		const r = rng(42);
		const pts: number[] = [];
		for (let i = 0; i < 700; i++) {
			const th = r() * Math.PI * 2;
			const y = 0.08 + r() * 0.92;
			const rr = Math.sqrt(1 - y * y);
			pts.push(Math.cos(th) * rr * radio * 0.9, y * radio * 0.9, Math.sin(th) * rr * radio * 0.9);
		}
		const g = new THREE.BufferGeometry();
		g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
		return g;
	}, [radio]);
	const grupoNubes = useMemo(() => {
		const r = rng(9);
		const lista: {p: V3; bolas: {p: V3; r: number}[]}[] = [];
		const lugares: V3[] = [
			[-30, 34, -70],
			[8, 42, -85],
			[34, 30, -64],
			[-55, 26, -40],
			[52, 38, -30],
			[-14, 30, -55],
			[20, 48, -110],
			[-8, 36, 70],
			[40, 30, 60],
		];
		lugares.forEach((p) => {
			const bolas: {p: V3; r: number}[] = [];
			const k = 4 + Math.floor(r() * 3);
			for (let i = 0; i < k; i++) bolas.push({p: [(i - k / 2) * 2.6 + r(), r() * 1.4 + (i > 0 && i < k - 1 ? 1 : 0), r() * 1.5], r: 2 + r() * 1.6});
			lista.push({p, bolas});
		});
		return lista;
	}, []);
	return (
		<group>
			<mesh geometry={G.esfera(32)} material={matDia} scale={radio * 2} renderOrder={-10} />
			{n > 0.001 ? <mesh geometry={G.esfera(32)} material={matNoche} scale={radio * 1.98} renderOrder={-9} /> : null}
			{n > 0.001 ? <points geometry={estrellas} material={matEstrella} renderOrder={-8} /> : null}
			{n > 0.001 ? (
				<group position={luna}>
					<mesh geometry={G.esfera(24)} material={matLuna} scale={9} />
					<mesh geometry={G.esfera(24)} material={matHalo} scale={22} />
				</group>
			) : null}
			{nubes && n < 0.999
				? grupoNubes.map((nb, i) => (
						<group key={i} position={nb.p}>
							{nb.bolas.map((b, j) => (
								<mesh key={j} geometry={G.esfera(16)} material={matNube} position={b.p} scale={b.r * 2} />
							))}
						</group>
					))
				: null}
		</group>
	);
};

// ============================================================
// piezas compartidas
// ============================================================
const VIDRIO = '#8db6dc';
const matVidrio = () => mat(VIDRIO, {r: 0.18, m: 0.12});

/** Material de ventana que se prende de noche (uno por set). */
const useVidrioLuz = (noche: number, calido = '#ffd98a') => {
	const m = useMatVivo(() => new THREE.MeshStandardMaterial({color: VIDRIO, roughness: 0.25, metalness: 0.1, emissive: new THREE.Color('#ffbe55')}));
	m.color.set(mezcla(VIDRIO, calido, noche));
	m.metalness = 0.12 * (1 - noche);
	m.emissiveIntensity = 1.15 * noche;
	return m;
};

/** Ventana en una fachada que mira a +Z: marco, vidrio, travesaño y repisa. */
const Ventana: React.FC<{p: V3; w: number; h: number; vidrio: THREE.Material; marco?: string; cortina?: string}> = ({p, w, h, vidrio, marco = '#f4f1ea', cortina}) => (
	<group position={p}>
		<B p={[0, 0, 0.03]} s={[w + 0.16, h + 0.16, 0.06]} c={marco} sombra={false} />
		<B p={[0, 0, 0.065]} s={[w, h, 0.02]} m={vidrio} sombra={false} />
		<B p={[0, 0, 0.08]} s={[0.05, h, 0.03]} c={marco} sombra={false} />
		<B p={[0, -h / 2 - 0.1, 0.1]} s={[w + 0.3, 0.07, 0.2]} c={marco} />
		{cortina ? <B p={[-w * 0.36, 0, 0.077]} s={[w * 0.22, h * 0.96, 0.01]} c={cortina} sombra={false} /> : null}
		{cortina ? <B p={[w * 0.36, 0, 0.077]} s={[w * 0.22, h * 0.96, 0.01]} c={cortina} sombra={false} /> : null}
	</group>
);

type TipoMaceta = 'arbusto' | 'alta' | 'flores' | 'colgante' | 'cactus';
/** Maceta con planta (base y = 0). */
const Maceta: React.FC<{p: V3; tipo: TipoMaceta; escala?: number; semilla?: number; color?: string}> = ({p, tipo, escala = 1, semilla = 1, color = '#c8643c'}) => {
	const datos = useMemo(() => {
		const r = rng(semilla * 31 + 7);
		const verdes = ['#3f9e4a', '#58b84f', '#2f8a43', '#6cc35a'];
		const bolas = Array.from({length: 6}, () => ({p: [(r() - 0.5) * 0.22, 0.28 + r() * 0.2, (r() - 0.5) * 0.22] as V3, r: 0.09 + r() * 0.06, c: verdes[Math.floor(r() * 4)]}));
		const hojas = Array.from({length: 6}, (_, i) => ({a: (i / 6) * Math.PI * 2 + r() * 0.4, inc: 0.12 + r() * 0.2, h: 0.35 + r() * 0.25}));
		const flores = Array.from({length: 5}, () => ({p: [(r() - 0.5) * 0.24, 0.42 + r() * 0.1, (r() - 0.5) * 0.24] as V3, c: ['#ff5d8f', '#ffd23f', '#ff8c42', '#c77dff'][Math.floor(r() * 4)]}));
		return {bolas, hojas, flores};
	}, [semilla]);
	return (
		<group position={p} scale={escala}>
			<Cil p={[0, 0, 0]} r={0.13} h={0.22} arriba={1.3} c={color} seg={16} />
			<Cil p={[0, 0.2, 0]} r={0.16} h={0.05} c={mezcla(color, '#000000', 0.1)} seg={16} />
			<Cil p={[0, 0.21, 0]} r={0.14} h={0.03} c="#5a3b25" seg={16} sombra={false} />
			{tipo === 'arbusto' || tipo === 'flores'
				? datos.bolas.map((b, i) => <Esf key={i} p={b.p} r={b.r} c={b.c} seg={12} />)
				: null}
			{tipo === 'flores' ? datos.flores.map((f, i) => <Esf key={`f${i}`} p={f.p} r={0.04} c={f.c} seg={10} sombra={false} />) : null}
			{tipo === 'alta'
				? datos.hojas.map((h, i) => (
						<group key={i} position={[0, 0.22, 0]} rotation={[h.inc * Math.cos(h.a), 0, h.inc * Math.sin(h.a)]}>
							<R p={[0, h.h / 2, 0]} s={[0.07, h.h, 0.025]} r={0.012} c={i % 2 ? '#2f8a43' : '#4fa64a'} rot={[0, h.a, 0]} />
						</group>
					))
				: null}
			{tipo === 'cactus' ? (
				<group>
					<R p={[0, 0.42, 0]} s={[0.12, 0.42, 0.12]} r={0.055} c="#4f9f5a" />
					<R p={[0.1, 0.45, 0]} s={[0.07, 0.16, 0.07]} r={0.03} c="#4f9f5a" />
					<Esf p={[0, 0.65, 0]} r={0.035} c="#ff6fa5" seg={10} />
				</group>
			) : null}
			{tipo === 'colgante'
				? datos.bolas.slice(0, 4).map((b, i) => (
						<group key={i}>
							<Esf p={[b.p[0], 0.27, b.p[2]]} r={0.1} c={b.c} seg={12} />
							<R p={[b.p[0] * 1.6, 0.05, b.p[2] * 1.6 + 0.08]} s={[0.05, 0.42, 0.05]} r={0.02} c="#3f9e4a" />
						</group>
					))
				: null}
		</group>
	);
};

const Arbol: React.FC<{p: V3; escala?: number; semilla?: number}> = ({p, escala = 1, semilla = 1}) => {
	const bolas = useMemo(() => {
		const r = rng(semilla * 13 + 3);
		return Array.from({length: 6}, (_, i) => ({
			p: [(r() - 0.5) * 1.6, 3.6 + r() * 1.4 + (i === 0 ? 0.8 : 0), (r() - 0.5) * 1.6] as V3,
			r: 0.9 + r() * 0.5,
			c: ['#3c9a45', '#4cae4f', '#358b3f'][i % 3],
		}));
	}, [semilla]);
	return (
		<group position={p} scale={escala}>
			<Cil p={[0, 0, 0]} r={0.6} h={0.08} c="#6b4a2f" seg={16} />
			<Cil p={[0, 0, 0]} r={0.16} h={3.8} arriba={0.7} c="#7a5234" seg={12} />
			{bolas.map((b, i) => (
				<Esf key={i} p={b.p} r={b.r} c={b.c} seg={16} />
			))}
		</group>
	);
};

/** Poste de luz con brazo hacia +Z; la cabeza brilla con `noche`. */
const Farol: React.FC<{p: V3; noche: number; rotY?: number}> = ({p, noche, rotY = 0}) => {
	const foco = useMatVivo(() => new THREE.MeshStandardMaterial({color: '#fff6dc', emissive: new THREE.Color('#ffd27a'), toneMapped: false}));
	foco.emissiveIntensity = 0.1 + 2.4 * noche;
	return (
		<group position={p} rotation={[0, rotY, 0]}>
			<Cil p={[0, 0, 0]} r={0.12} h={0.3} c="#3a4250" seg={12} />
			<Cil p={[0, 0, 0]} r={0.06} h={5.2} c="#3a4250" seg={10} />
			<Palo a={[0, 5.1, 0]} b={[0, 5.3, 1.1]} r={0.05} c="#3a4250" />
			<R p={[0, 5.24, 1.25]} s={[0.36, 0.14, 0.6]} r={0.05} c="#3a4250" />
			<B p={[0, 5.16, 1.25]} s={[0.28, 0.03, 0.48]} m={foco} sombra={false} />
		</group>
	);
};

const CocheJuguete: React.FC<{p: V3; rotY?: number; color?: string}> = ({p, rotY = 0, color = '#e84b3c'}) => (
	<group position={p} rotation={[0, rotY, 0]}>
		<R p={[0, 0.55, 0]} s={[3.8, 0.7, 1.7]} r={0.25} c={color} />
		<R p={[-0.2, 1.15, 0]} s={[2.1, 0.62, 1.5]} r={0.22} c={color} />
		<B p={[-0.2, 1.15, 0]} s={[1.9, 0.44, 1.52]} m={matVidrio()} sombra={false} />
		<B p={[0.75, 1.15, 0]} s={[0.04, 0.46, 1.42]} m={matVidrio()} rot={[0, 0, -0.5]} sombra={false} />
		{[
			[-1.2, 0.85],
			[1.2, 0.85],
			[-1.2, -0.85],
			[1.2, -0.85],
		].map(([x, z], i) => (
			<group key={i} position={[x, 0.36, z]} rotation={[Math.PI / 2, 0, 0]}>
				<mesh geometry={G.cil(18)} material={mat('#23252b', {r: 0.9})} scale={[0.72, 0.28, 0.72]} castShadow />
				<mesh geometry={G.cil(12)} material={mat('#c9ced6', {m: 0.5, r: 0.3})} scale={[0.36, 0.3, 0.36]} />
			</group>
		))}
		<B p={[1.91, 0.62, 0.55]} s={[0.04, 0.16, 0.3]} c="#fff6c8" o={{e: '#fff2b0', ei: 0.6}} sombra={false} />
		<B p={[1.91, 0.62, -0.55]} s={[0.04, 0.16, 0.3]} c="#fff6c8" o={{e: '#fff2b0', ei: 0.6}} sombra={false} />
	</group>
);

// ============================================================
// 1. Edificio exterior
// ============================================================
const PISO_H = 3;
const COLS_A = [-6, -2, 2, 6];
/** Donde se para el VECINO en el balcón 4B (piso del balcón). */
export const BALCON_4B: V3 = [-2, 9.18, 0.72];
/** Centro del hueco de la ventana del narrador (edificio de enfrente, piso 4), a la altura de los ojos.
 *  Una cámara aquí mirando a BALCON_4B (+1.4 en y) da el POV de binoculares. */
export const VENTANA_PROTA: V3 = [-2, 10.55, 16.4];
/** Donde se para el PROTA (adentro de su cuarto, detrás de la ventana), mirando hacia -Z. */
export const PROTA_EN_VENTANA: V3 = [-2, 9.0, 17.2];
const Z_ENFRENTE = 16.5;

type ItemBalcon = 'silla' | 'bici' | 'maceta' | 'tendedero' | 'nada';

const Balcon: React.FC<{x: number; y: number; items: ItemBalcon[]; semilla: number}> = ({x, y, items, semilla}) => (
	<group position={[x, y, 0]}>
		<R p={[0, 0.09, 0.68]} s={[2.7, 0.18, 1.36]} r={0.03} c="#ece6da" />
		<B p={[0, 1.05, 1.31]} s={[2.7, 0.07, 0.08]} c="#2f3540" o={{m: 0.4, r: 0.4}} />
		<B p={[-1.32, 1.05, 0.7]} s={[0.06, 0.07, 1.25]} c="#2f3540" o={{m: 0.4, r: 0.4}} />
		<B p={[1.32, 1.05, 0.7]} s={[0.06, 0.07, 1.25]} c="#2f3540" o={{m: 0.4, r: 0.4}} />
		{items.includes('silla') ? (
			<group position={[0.7, 0.18, 0.5]} rotation={[0, -0.4, 0]}>
				<B p={[0, 0.42, 0]} s={[0.45, 0.05, 0.45]} c="#e9a23b" />
				<B p={[0, 0.7, -0.2]} s={[0.45, 0.5, 0.05]} c="#e9a23b" />
				{[
					[-0.19, -0.19],
					[0.19, -0.19],
					[-0.19, 0.19],
					[0.19, 0.19],
				].map(([a, b], i) => (
					<B key={i} p={[a, 0.2, b]} s={[0.04, 0.42, 0.04]} c="#555c66" />
				))}
			</group>
		) : null}
		{items.includes('bici') ? (
			<group position={[-0.4, 0.18, 0.35]}>
				<mesh geometry={G.toro(0.3, 0.03)} material={mat('#2a2d33')} position={[-0.5, 0.32, 0]} castShadow />
				<mesh geometry={G.toro(0.3, 0.03)} material={mat('#2a2d33')} position={[0.5, 0.32, 0]} castShadow />
				<Palo a={[-0.5, 0.32, 0]} b={[0.05, 0.75, 0]} r={0.03} c="#2b9ad1" />
				<Palo a={[0.5, 0.32, 0]} b={[0.05, 0.75, 0]} r={0.03} c="#2b9ad1" />
			</group>
		) : null}
		{items.includes('maceta') ? <Maceta p={[-1.0, 0.18, 1.05]} tipo="arbusto" semilla={semilla} escala={1.1} /> : null}
		{items.includes('tendedero') ? (
			<group>
				<Palo a={[-1.2, 0.18, 0.3]} b={[-1.2, 1.2, 0.3]} r={0.02} c="#9aa1aa" />
				<Palo a={[1.2, 0.18, 0.3]} b={[1.2, 1.2, 0.3]} r={0.02} c="#9aa1aa" />
				<Palo a={[-1.2, 1.18, 0.3]} b={[1.2, 1.18, 0.3]} r={0.008} c="#dddddd" sombra={false} />
				<B p={[-0.5, 0.93, 0.3]} s={[0.4, 0.5, 0.02]} c="#ff7f7f" />
				<B p={[0.2, 0.98, 0.3]} s={[0.35, 0.4, 0.02]} c="#7fc6ff" />
			</group>
		) : null}
	</group>
);

/** Barrotes de todos los balcones en una sola InstancedMesh. */
const useBarrotes = (balcones: {x: number; y: number}[]) =>
	useMemo(() => {
		const items: Inst[] = [];
		balcones.forEach(({x, y}) => {
			for (let i = 0; i <= 17; i++) items.push({p: [x - 1.32 + i * (2.64 / 17), y + 0.6, 1.31], s: [0.03, 0.88, 0.03]});
			for (let i = 1; i <= 7; i++) {
				items.push({p: [x - 1.32, y + 0.6, 1.31 - i * 0.17], s: [0.03, 0.88, 0.03]});
				items.push({p: [x + 1.32, y + 0.6, 1.31 - i * 0.17], s: [0.03, 0.88, 0.03]});
			}
		});
		return items;
	}, [balcones]);

/** El balcón 4B: lleno de macetas alrededor (centro libre para el vecino). */
const Jardin4B: React.FC<{x: number; y: number}> = ({x, y}) => {
	const macetas = useMemo(() => {
		const tipos: TipoMaceta[] = ['flores', 'alta', 'arbusto', 'cactus', 'flores', 'alta', 'arbusto', 'flores', 'alta', 'arbusto', 'flores', 'cactus', 'alta', 'arbusto'];
		const colores = ['#c8643c', '#d9824f', '#e8e2d4', '#4f7fd1', '#c8643c', '#f2c14e'];
		const lugares: {p: V3; e: number}[] = [];
		for (let i = 0; i < 7; i++) lugares.push({p: [-1.12 + i * 0.37, 0.18, 1.12], e: 1 + (i % 3) * 0.15});
		for (let i = 0; i < 3; i++) lugares.push({p: [-1.12, 0.18, 0.78 - i * 0.32], e: 1.1});
		for (let i = 0; i < 3; i++) lugares.push({p: [1.12, 0.18, 0.78 - i * 0.32], e: 1.2});
		return lugares.map((l, i) => ({...l, tipo: tipos[i % tipos.length], color: colores[i % colores.length]}));
	}, []);
	return (
		<group position={[x, y, 0]}>
			{macetas.map((m, i) => (
				<Maceta key={i} p={m.p} tipo={m.tipo} escala={m.e} semilla={i + 40} color={m.color} />
			))}
			{/* macetas colgantes del balcón de arriba */}
			{[-0.8, 0.85].map((mx, i) => (
				<group key={i}>
					<Palo a={[mx, 2.98, 1.0]} b={[mx, 2.3, 1.0]} r={0.008} c="#d9cbb0" sombra={false} />
					<Maceta p={[mx, 2.0, 1.0]} tipo="colgante" semilla={70 + i} escala={0.9} color="#e8e2d4" />
				</group>
			))}
			{/* jardinera sobre el barandal */}
			<R p={[0.8, 1.16, 1.42]} s={[0.9, 0.18, 0.24]} r={0.03} c="#8b5a3c" />
			{[0.5, 0.8, 1.1].map((fx, i) => (
				<group key={i}>
					<Esf p={[fx, 1.32, 1.42]} r={0.13} c={i % 2 ? '#58b84f' : '#3f9e4a'} seg={12} />
					<Esf p={[fx + 0.05, 1.42, 1.48]} r={0.045} c={['#ff5d8f', '#ffd23f', '#c77dff', '#ff8c42'][i]} seg={10} sombra={false} />
				</group>
			))}
			<Regadera position={[0.75, 0.18, 0.35]} rotationY={-0.6} escala={1.2} />
		</group>
	);
};

/** Fachada del edificio del vecino (5 pisos, balcones), en el origen mirando a +Z. */
const EdificioVecino: React.FC<{noche: number}> = ({noche}) => {
	const luz = useVidrioLuz(noche);
	const vidrio = matVidrio();
	const balcones = useMemo(() => {
		const l: {x: number; y: number}[] = [];
		for (let p = 1; p < 5; p++) COLS_A.forEach((x) => l.push({x, y: p * PISO_H}));
		return l;
	}, []);
	const barrotes = useBarrotes(balcones);
	const prendidas = useMemo(() => {
		const r = rng(77);
		return balcones.map(() => [r() < 0.5, r() < 0.4] as const);
	}, [balcones]);
	const itemsDe = useMemo(() => {
		const r = rng(5);
		const op: ItemBalcon[] = ['silla', 'bici', 'maceta', 'tendedero', 'nada', 'nada'];
		return balcones.map(() => [op[Math.floor(r() * op.length)], op[Math.floor(r() * op.length)]]);
	}, [balcones]);
	const MURO = '#e9a27c';
	const BORDE = '#f6efe2';
	return (
		<group>
			<B p={[0, 7.5, -5]} s={[16, 15, 10]} c={MURO} o={{r: 0.85}} />
			{/* planta baja de piedra clara */}
			<B p={[0, 1.5, -0.02]} s={[16.1, 3, 0.1]} c="#d8cdbb" />
			{/* cornisas por piso y pilastras */}
			{[3, 6, 9, 12].map((y) => (
				<B key={y} p={[0, y, 0.06]} s={[16.3, 0.2, 0.26]} c={BORDE} />
			))}
			<B p={[0, 15.15, 0.1]} s={[16.6, 0.45, 0.5]} c={BORDE} />
			<B p={[0, 15.7, -0.1]} s={[16.2, 0.7, 0.2]} c={MURO} />
			{[-8, -4, 0, 4, 8].map((x) => (
				<B key={x} p={[x, 9, 0.04]} s={[0.34, 12, 0.12]} c="#dd9470" />
			))}
			{/* entrada */}
			<group position={[0, 0, 0]}>
				<B p={[0, 1.25, 0.06]} s={[2.4, 2.6, 0.1]} c="#2e3b4a" />
				<B p={[-0.52, 1.2, 0.12]} s={[0.98, 2.3, 0.03]} m={vidrio} sombra={false} />
				<B p={[0.52, 1.2, 0.12]} s={[0.98, 2.3, 0.03]} m={vidrio} sombra={false} />
				<B p={[-0.12, 1.15, 0.16]} s={[0.04, 0.4, 0.04]} c="#d8d8d8" o={{m: 0.7, r: 0.3}} />
				<B p={[0.12, 1.15, 0.16]} s={[0.04, 0.4, 0.04]} c="#d8d8d8" o={{m: 0.7, r: 0.3}} />
				<R p={[0, 2.78, 0.65]} s={[3.2, 0.16, 1.3]} r={0.05} c="#2a9d8f" />
				<B p={[0, 0.04, 0.55]} s={[2.8, 0.08, 1.0]} c="#bdb3a3" />
				<Lamina p={[1.7, 2.3, 0.04]} s={[0.6, 0.3]} m={matMapa('num128', () => texLetrero('128', {fondo: '#1f2a36', tinta: '#ffffff', w: 256, h: 128}))} />
				{/* buzones */}
				<B p={[-1.9, 1.3, 0.1]} s={[0.7, 0.6, 0.12]} c="#c9a24a" o={{m: 0.4, r: 0.4}} />
			</group>
			{/* locales de planta baja */}
			{[-5, 5].map((x, i) => (
				<group key={x}>
					<Ventana p={[x, 1.45, 0.02]} w={3.2} h={1.8} vidrio={i === 0 ? luz : vidrio} marco="#2e3b4a" />
					<R p={[x, 2.6, 0.45]} s={[3.6, 0.12, 0.9]} r={0.04} c={i === 0 ? '#f2c14e' : '#ef6f6c'} rot={[0.25, 0, 0]} />
				</group>
			))}
			{/* pisos 2..5 */}
			{balcones.map((b, i) => {
				const es4B = b.y === 9 && b.x === -2;
				const [pd, pv] = prendidas[i];
				return (
					<group key={i}>
						<Ventana p={[b.x, b.y + 1.33, 0.02]} w={1.5} h={2.2} vidrio={es4B || pd ? luz : vidrio} cortina={es4B ? '#7b4fa0' : i % 3 === 0 ? '#e9e2c9' : undefined} />
						<Ventana p={[b.x + 1.6, b.y + 1.75, 0.02]} w={0.46} h={1.1} vidrio={pv ? luz : vidrio} />
						<Balcon x={b.x} y={b.y} items={es4B ? ['nada'] : itemsDe[i]} semilla={i} />
					</group>
				);
			})}
			<Instancias items={barrotes} m={mat('#2f3540', {m: 0.4, r: 0.4})} />
			<Jardin4B x={-2} y={9} />
			{/* letrero chiquito del 4B en la losa del balcón */}
			<Lamina p={[-2, 9.09, 1.365]} s={[0.36, 0.14]} m={matMapa('balc4b', () => texLetrero('4B', {fondo: '#f6efe2', tinta: '#7b4fa0', w: 256, h: 100}))} />
			{/* tinacos en la azotea */}
			<Cil p={[4.5, 15.9, -3]} r={0.7} h={1.4} c="#26292e" seg={20} />
			<Cil p={[6.2, 15.9, -3.4]} r={0.6} h={1.2} c="#26292e" seg={20} />
			<Palo a={[-5, 16, -2]} b={[-5, 18.5, -2]} r={0.04} c="#8d939b" />
			<Palo a={[-5.8, 18.2, -2]} b={[-4.2, 18.2, -2]} r={0.025} c="#8d939b" />
			<Palo a={[-5.5, 17.7, -2]} b={[-4.5, 17.7, -2]} r={0.025} c="#8d939b" />
		</group>
	);
};

/** Bloque vecino simple con rejilla de ventanas (instanciadas). */
const Bloque: React.FC<{p: V3; s: V3; color: string; noche: number; semilla: number; luz: THREE.Material}> = ({p, s, color, semilla, luz}) => {
	const [w, h, d] = s;
	const {oscuras, prendidas} = useMemo(() => {
		const r = rng(semilla);
		const o: Inst[] = [];
		const q: Inst[] = [];
		const cols = Math.max(1, Math.floor(w / 1.8));
		const filas = Math.max(1, Math.floor((h - 1) / PISO_H));
		for (let f = 0; f < filas; f++)
			for (let c = 0; c < cols; c++) {
				const it: Inst = {p: [-w / 2 + (c + 0.5) * (w / cols), 1.7 + f * PISO_H, 0.03], s: [1.0, 1.3, 0.06]};
				(r() < 0.4 ? q : o).push(it);
			}
		return {oscuras: o, prendidas: q};
	}, [w, h, semilla]);
	const marcos = useMemo(() => [...oscuras, ...prendidas].map((it) => ({p: [it.p[0], it.p[1], 0.01] as V3, s: [1.16, 1.46, 0.04] as V3})), [oscuras, prendidas]);
	return (
		<group position={p}>
			<B p={[0, h / 2, -d / 2]} s={[w, h, d]} c={color} o={{r: 0.85}} />
			<B p={[0, h + 0.15, -0.1]} s={[w + 0.3, 0.3, 0.4]} c="#f3eee4" />
			<Instancias items={marcos} m={mat('#f4f1ea')} sombra={false} />
			<Instancias items={oscuras} m={matVidrio()} sombra={false} />
			<Instancias items={prendidas} m={luz} sombra={false} />
		</group>
	);
};

/** Edificio de enfrente (el del narrador), mirando a +Z en su espacio local; se coloca girado 180°. */
const EdificioNarrador: React.FC<{noche: number}> = ({noche}) => {
	const luz = useVidrioLuz(noche);
	const vidrio = matVidrio();
	const MURO = '#9cb7cf';
	const hx = 2; // x local del hueco (queda en x = -2 del mundo al girar 180°)
	const y0 = 9.9;
	const y1 = 11.4;
	const W = 18;
	const H = 15;
	const E = 0.25;
	const lampara = useMatVivo(() => new THREE.MeshStandardMaterial({color: '#fff3d6', emissive: new THREE.Color('#ffc46b'), toneMapped: false}));
	lampara.emissiveIntensity = 0.6 + 1.6 * noche;
	const ventanas = useMemo(() => {
		const r = rng(303);
		const l: {p: V3; lit: boolean}[] = [];
		for (let p = 0; p < 5; p++)
			for (const x of [-7, -3.5, 2, 6]) {
				if (p === 3 && x === 2) continue;
				l.push({p: [x, p * PISO_H + 1.75, 0], lit: r() < 0.45});
			}
		return l;
	}, []);
	return (
		<group>
			{/* muro frontal con hueco */}
			<B p={[(-W / 2 + hx - 0.9) / 2, H / 2, -E / 2]} s={[hx - 0.9 + W / 2, H, E]} c={MURO} />
			<B p={[(W / 2 + hx + 0.9) / 2, H / 2, -E / 2]} s={[W / 2 - hx - 0.9, H, E]} c={MURO} />
			<B p={[hx, y0 / 2, -E / 2]} s={[1.8, y0, E]} c={MURO} />
			<B p={[hx, (H + y1) / 2, -E / 2]} s={[1.8, H - y1, E]} c={MURO} />
			{/* cuerpo y costados */}
			<B p={[0, H / 2, -8]} s={[W, H, 8]} c={MURO} />
			<B p={[-W / 2 + 0.1, H / 2, -2]} s={[0.2, H, 4]} c={MURO} />
			<B p={[W / 2 - 0.1, H / 2, -2]} s={[0.2, H, 4]} c={MURO} />
			<B p={[0, H + 0.1, -2]} s={[W, 0.2, 4]} c={MURO} />
			{[3, 6, 9, 12].map((y) => (
				<B key={y} p={[0, y, 0.05]} s={[W + 0.2, 0.18, 0.2]} c="#eef3f7" />
			))}
			<B p={[0, H, 0.08]} s={[W + 0.4, 0.4, 0.4]} c="#eef3f7" />
			{ventanas.map((v, i) => (
				<Ventana key={i} p={v.p} w={1.6} h={1.5} vidrio={v.lit ? luz : vidrio} cortina={i % 4 === 1 ? '#f3d9a4' : undefined} />
			))}
			{/* marco del hueco del narrador */}
			<B p={[hx, y0 - 0.06, 0.1]} s={[2.1, 0.1, 0.3]} c="#f4f1ea" />
			<B p={[hx, y1 + 0.06, 0.02]} s={[2.0, 0.12, 0.12]} c="#f4f1ea" />
			<B p={[hx - 0.95, (y0 + y1) / 2, 0.02]} s={[0.12, y1 - y0, 0.12]} c="#f4f1ea" />
			<B p={[hx + 0.95, (y0 + y1) / 2, 0.02]} s={[0.12, y1 - y0, 0.12]} c="#f4f1ea" />
			{/* cuarto del narrador detrás del hueco */}
			<group position={[hx, 9, 0]}>
				<B p={[0, 0.05, -1.8]} s={[3.2, 0.1, 3.3]} c="#a7754c" />
				<B p={[0, 2.95, -1.8]} s={[3.2, 0.1, 3.3]} c="#f1e6d3" />
				<B p={[-1.55, 1.5, -1.8]} s={[0.1, 3, 3.3]} c="#f0c987" />
				<B p={[1.55, 1.5, -1.8]} s={[0.1, 3, 3.3]} c="#f0c987" />
				<B p={[0, 1.5, -3.4]} s={[3.2, 3, 0.1]} c="#f3d49b" />
				<B p={[0.6, 1.9, -3.33]} s={[0.6, 0.8, 0.02]} c="#3e6fb0" />
				<B p={[-0.8, 0.45, -2.8]} s={[1.0, 0.8, 0.6]} c="#7a5234" />
				<Cil p={[-0.8, 0.85, -2.8]} r={0.04} h={0.4} c="#444444" seg={8} />
				<Esf p={[-0.8, 1.32, -2.8]} r={0.13} m={lampara} sombra={false} />
				<pointLight position={[0, 2.4, -1.6]} intensity={2 + 6 * noche} distance={6} decay={1.6} color="#ffcf8a" />
				{/* cortinas abiertas */}
				<B p={[-1.05, 1.65, -0.3]} s={[0.4, 1.9, 0.05]} c="#d84f4f" />
				<B p={[1.05, 1.65, -0.3]} s={[0.4, 1.9, 0.05]} c="#d84f4f" />
			</group>
		</group>
	);
};

export type EdificioExteriorProps = {
	/** 0 = día (cielo azul con nubes) · 1 = noche (estrellas, luna, ventanas y faroles prendidos). */
	noche?: number;
	/** Pinta el domo de cielo. Por defecto true. */
	cielo?: boolean;
};

/** Calle con el edificio del vecino (z ≤ 0, balcón 4B en BALCON_4B) y el del narrador enfrente (z ≈ 16.5). */
export const EdificioExterior: React.FC<EdificioExteriorProps> = ({noche = 0, cielo = true}) => {
	const n = clamp01(noche);
	const luzBloques = useVidrioLuz(n);
	return (
		<group>
			{cielo ? <Cielo noche={n} /> : null}
			{/* suelo, banquetas y calle */}
			<B p={[0, -0.4, 0]} s={[200, 0.4, 200]} c="#8f9a86" sombra={false} />
			<mesh geometry={G.caja()} material={matMapa('banq', () => texBanqueta(40, 2))} position={[0, -0.075, 1.75]} scale={[80, 0.15, 3.5]} receiveShadow />
			<mesh geometry={G.caja()} material={matMapa('banq2', () => texBanqueta(40, 2))} position={[0, -0.075, 14.5]} scale={[80, 0.15, 4]} receiveShadow />
			<B p={[0, -0.07, 3.55]} s={[80, 0.16, 0.14]} c="#e5e2db" />
			<B p={[0, -0.07, 12.45]} s={[80, 0.16, 0.14]} c="#e5e2db" />
			<mesh geometry={G.caja()} material={matMapa('asf', () => texAsfalto(30, 4))} position={[0, -0.25, 8]} scale={[80, 0.2, 8.8]} receiveShadow />
			<Instancias
				items={Array.from({length: 22}, (_, i) => ({p: [-42 + i * 4, -0.145, 8] as V3, s: [2, 0.01, 0.16] as V3}))}
				m={mat('#f2c230', {r: 0.6})}
				sombra={false}
			/>
			<Instancias items={Array.from({length: 7}, (_, i) => ({p: [11.5, -0.145, 4.4 + i * 1.2] as V3, s: [2.4, 0.01, 0.6] as V3}))} m={mat('#f2f2f2', {r: 0.6})} sombra={false} />
			{/* pasto frente al edificio */}
			<B p={[-5, 0.03, 0.9]} s={[5, 0.06, 1.2]} c="#5fb84e" />
			<B p={[5, 0.03, 0.9]} s={[5, 0.06, 1.2]} c="#5fb84e" />
			<EdificioVecino noche={n} />
			<Bloque p={[-14.2, 0, -0.5]} s={[12, 12.4, 10]} color="#f0cf6b" noche={n} semilla={11} luz={luzBloques} />
			<Bloque p={[14.6, 0, -0.8]} s={[13, 18.4, 10]} color="#8fcbb3" noche={n} semilla={12} luz={luzBloques} />
			<Bloque p={[-30, 0, -3]} s={[18, 21.4, 10]} color="#c9b2e0" noche={n} semilla={13} luz={luzBloques} />
			<Bloque p={[31, 0, -3]} s={[16, 9.4, 10]} color="#f2a7a0" noche={n} semilla={14} luz={luzBloques} />
			<group position={[0, 0, Z_ENFRENTE]} rotation={[0, Math.PI, 0]}>
				<EdificioNarrador noche={n} />
			</group>
			<Bloque p={[17, 0, Z_ENFRENTE]} s={[15, 12.4, 10]} color="#f3b562" noche={n} semilla={15} luz={luzBloques} />
			{/* árboles y faroles */}
			<Arbol p={[-9.6, 0, 2.3]} semilla={1} />
			<Arbol p={[9.8, 0, 2.3]} semilla={2} escala={1.1} />
			<Arbol p={[-21, 0, 2.3]} semilla={3} />
			<Arbol p={[12.5, 0, 14.2]} semilla={4} />
			<Farol p={[-5.5, 0, 3.0]} noche={n} />
			<Farol p={[7.5, 0, 3.0]} noche={n} />
			<Farol p={[1, 0, 13.0]} noche={n} rotY={Math.PI} />
			{n > 0.02 ? <pointLight position={[-5.5, 4.9, 4.2]} intensity={10 * n} distance={11} decay={1.7} color="#ffd38a" /> : null}
			{n > 0.02 ? <pointLight position={[7.5, 4.9, 4.2]} intensity={10 * n} distance={11} decay={1.7} color="#ffd38a" /> : null}
			<CocheJuguete p={[5.5, -0.15, 5.4]} />
			<CocheJuguete p={[-13, -0.15, 10.6]} rotY={Math.PI} color="#3b7ddd" />
		</group>
	);
};

// ============================================================
// 2. Pasillo (piso 4)
// ============================================================
/** Umbral de la puerta 4B (centro, al ras del piso). Para pararse frente a ella: z ≈ -0.9. */
export const PUERTA_4B: V3 = [0, 0, -1.5];
const Z_PARED = -1.5;

const Puerta: React.FC<{x: number; numero: string; color: string; grande?: boolean; abierta?: number}> = ({x, numero, color, grande, abierta = 0}) => {
	const placa = matMapa(`placa${numero}${grande}`, () =>
		texLetrero(numero, {fondo: grande ? '#e9c25a' : '#d6b45a', tinta: '#2b2118', marco: '#8a6a2a', w: 256, h: 160, tam: 118}),
	);
	return (
		<group position={[x, 0, Z_PARED]}>
			{/* marco */}
			<B p={[-0.62, 1.13, 0.06]} s={[0.12, 2.26, 0.14]} c="#f2ede3" />
			<B p={[0.62, 1.13, 0.06]} s={[0.12, 2.26, 0.14]} c="#f2ede3" />
			<B p={[0, 2.3, 0.06]} s={[1.36, 0.12, 0.14]} c="#f2ede3" />
			{/* hoja: bisagra a la izquierda, abre hacia adentro (-Z) */}
			<group position={[-0.55, 0, 0.0]} rotation={[0, abierta * 1.75, 0]}>
				<group position={[0.55, 0, 0]}>
					<R p={[0, 1.12, 0]} s={[1.08, 2.22, 0.07]} r={0.015} c={color} />
					<B p={[0, 1.6, 0.04]} s={[0.78, 0.7, 0.012]} c={mezcla(color, '#000000', 0.12)} />
					<B p={[0, 0.6, 0.04]} s={[0.78, 0.7, 0.012]} c={mezcla(color, '#000000', 0.12)} />
					<Esf p={[0.4, 1.05, 0.07]} r={0.045} c="#d9b44a" o={{m: 0.8, r: 0.25}} />
					<Cil p={[0, 1.55, 0.035]} r={0.018} h={0.02} c="#d9b44a" rot={[Math.PI / 2, 0, 0]} />
					<Lamina p={[0, grande ? 1.9 : 1.95, 0.0451]} s={grande ? [0.44, 0.275] : [0.28, 0.175]} m={placa} />
				</group>
			</group>
		</group>
	);
};

export type PasilloProps = {
	/** 0 = puerta 4B cerrada · 1 = abierta (~100°, se ve el depa oscuro detrás). */
	puertaAbierta?: number;
};

/** Pasillo del piso 4: pared del fondo en z = -1.5 con las puertas 4A (x=-3.4), 4B (x=0), 4C (x=3.4). */
export const Pasillo: React.FC<PasilloProps> = ({puertaAbierta = 0}) => {
	const a = clamp01(puertaAbierta);
	const panel = mat('#f7fbff', {e: '#eaf4ff', ei: 1.4, tm: false});
	const MURO = '#efe3c8';
	const ZOCALO = '#7fae9a';
	const muro = (x0: number, x1: number, y0 = 0, y1 = 3) => (
		<group key={`${x0}|${y0}`}>
			<B p={[(x0 + x1) / 2, (Math.max(y0, 1.0) + y1) / 2, Z_PARED - 0.08]} s={[x1 - x0, y1 - Math.max(y0, 1.0), 0.16]} c={MURO} o={{r: 0.9}} />
			{y0 < 1.0 ? <B p={[(x0 + x1) / 2, (y0 + 1.0) / 2, Z_PARED - 0.07]} s={[x1 - x0, 1.0 - y0, 0.18]} c={ZOCALO} /> : null}
		</group>
	);
	return (
		<group>
			{/* piso de mosaico y techo */}
			<mesh geometry={G.caja()} material={matMapa('pisoPas', () => texBaldosa('pas', 14, 6, '#e9e4da', '#c9c3b8', '#b3ab9e'))} position={[0, -0.05, 1.25]} scale={[14, 0.1, 5.5]} receiveShadow />
			<B p={[0, 3.05, 1.25]} s={[14, 0.1, 5.5]} c="#f5f2ec" sombra={false} />
			{/* pared del fondo con hueco de la 4B */}
			{muro(-7, -0.55)}
			{muro(0.55, 7)}
			<B p={[0, 2.65, Z_PARED - 0.08]} s={[1.1, 0.7, 0.16]} c={MURO} />
			<B p={[0, 1.0, Z_PARED + 0.01]} s={[14, 0.05, 0.03]} c="#5f8f7b" sombra={false} />
			{/* paredes laterales */}
			<B p={[-7.05, 1.5, 1.25]} s={[0.1, 3, 5.5]} c={MURO} />
			<B p={[7.05, 1.5, 1.25]} s={[0.1, 3, 5.5]} c={MURO} />
			<Ventana p={[6.98, 1.7, 0.6]} w={1.4} h={1.3} vidrio={mat('#1d2a55', {e: '#22306a', ei: 0.6})} />
			{/* el depa oscuro detrás de la 4B */}
			<B p={[0, 1.5, Z_PARED - 1.7]} s={[3, 3, 0.1]} c="#141218" />
			<B p={[-1.5, 1.5, Z_PARED - 0.9]} s={[0.1, 3, 1.6]} c="#16141b" />
			<B p={[1.5, 1.5, Z_PARED - 0.9]} s={[0.1, 3, 1.6]} c="#16141b" />
			<B p={[0, 0.0, Z_PARED - 0.9]} s={[3, 0.02, 1.6]} c="#221d24" />
			<B p={[0, 3.0, Z_PARED - 0.9]} s={[3, 0.02, 1.6]} c="#141218" />
			{a > 0.05 ? <CajaJugo position={[0.25, 0.01, Z_PARED - 0.6]} escala={1.6} rotationY={0.5} /> : null}
			{/* placas grandes sobre cada puerta */}
			{[
				[-3.4, '4A', false],
				[0, '4B', true],
				[3.4, '4C', false],
			].map(([x, num, g]) => (
				<group key={num as string} position={[x as number, 2.66, Z_PARED + 0.012]}>
					<B p={[0, 0, -0.006]} s={g ? [0.72, 0.46, 0.02] : [0.5, 0.32, 0.02]} c="#6b5226" />
					<Lamina p={[0, 0, 0.005]} s={g ? [0.66, 0.4] : [0.45, 0.28]} m={matMapa(`placaMuro${num}`, () => texLetrero(num as string, {fondo: '#e9c25a', tinta: '#2b2118', w: 256, h: 160, tam: 120}))} />
				</group>
			))}
			<Puerta x={-3.4} numero="4A" color="#8c5a3c" />
			<Puerta x={0} numero="4B" color="#3d6b8c" grande abierta={a} />
			<Puerta x={3.4} numero="4C" color="#8c5a3c" />
			{/* tapete */}
			<R p={[0, 0.012, -0.95]} s={[1.0, 0.024, 0.6]} r={0.01} c="#5c3b22" />
			<Lamina p={[0, 0.0245, -0.95]} s={[0.94, 0.54]} rot={[-Math.PI / 2, 0, 0]} m={matMapa('tapete', () => texLetrero('BIENVENIDOS', {fondo: '#8b5e3c', tinta: '#f3dcb2', marco: '#c9a27a', w: 512, h: 300, tam: 54}))} />
			{/* planta del vecino junto a su puerta */}
			<Maceta p={[0.95, 0, -1.15]} tipo="alta" escala={2.2} semilla={5} color="#e8e2d4" />
			<Maceta p={[-4.3, 0, -1.15]} tipo="arbusto" escala={1.6} semilla={8} />
			{/* luces de techo */}
			{[-4.2, 0, 4.2].map((x) => (
				<group key={x}>
					<B p={[x, 2.98, 0.6]} s={[1.3, 0.06, 0.45]} c="#d8dde3" sombra={false} />
					<B p={[x, 2.945, 0.6]} s={[1.2, 0.02, 0.36]} m={panel} sombra={false} />
				</group>
			))}
			{/* extintor y tablero de avisos */}
			<group position={[-6.2, 0, Z_PARED]}>
				<Cil p={[0, 0.9, 0.16]} r={0.1} h={0.5} c="#d93a2b" seg={16} />
				<B p={[0, 1.45, 0.12]} s={[0.08, 0.1, 0.08]} c="#222222" />
			</group>
			<group position={[1.95, 1.55, Z_PARED + 0.01]}>
				<B p={[0, 0, 0.02]} s={[0.9, 0.65, 0.04]} c="#b98a5a" />
				<Lamina
					p={[-0.15, 0.04, 0.045]}
					s={[0.4, 0.46]}
					rot={[0, 0, 0.05]}
					m={matMapa('aviso', () => texLetrero('AVISO', {fondo: '#fffbe6', tinta: '#c0392b', w: 256, h: 300, tam: 56, sub: 'NO REGAR DE NOCHE'}))}
				/>
				<B p={[0.25, -0.05, 0.045]} s={[0.25, 0.3, 0.005]} c="#9fd3ff" rot={[0, 0, -0.08]} />
			</group>
			{/* lámparas de pared */}
			{[-1.05, 1.05].map((x) => (
				<R key={x} p={[x, 2.1, Z_PARED + 0.08]} s={[0.22, 0.28, 0.12]} r={0.05} c="#fff2d2" o={{e: '#ffd690', ei: 0.9}} />
			))}
		</group>
	);
};

// ============================================================
// 3. Departamento 4B por dentro
// ============================================================
export const CENTRO_DEPTO: V3 = [0, 0, 0.3];

const ETIQ_CEREAL = ['CHOCO BOMBAS', 'AZUQUITAS', 'ARO-ARO', 'MIEL POPS'];
const COL_CEREAL = ['#e53935', '#fb8c00', '#8e24aa', '#fdd835'];

const CajaCereal: React.FC<{p: V3; i: number; rot?: V3}> = ({p, i, rot}) => {
	const m = matMapa(`cereal${i}`, () =>
		lienzo(160, 224, (ctx) => {
			ctx.fillStyle = COL_CEREAL[i % 4];
			ctx.fillRect(0, 0, 160, 224);
			ctx.fillStyle = '#ffffff';
			ctx.beginPath();
			ctx.ellipse(80, 140, 56, 40, 0, 0, Math.PI * 2);
			ctx.fill();
			ctx.fillStyle = '#c98b3a';
			for (let k = 0; k < 7; k++) {
				ctx.beginPath();
				ctx.arc(52 + (k % 4) * 18, 130 + Math.floor(k / 4) * 18, 8, 0, Math.PI * 2);
				ctx.fill();
			}
			ctx.fillStyle = '#ffffff';
			ctx.font = `26px ${FUENTE}`;
			ctx.textAlign = 'center';
			const pal = ETIQ_CEREAL[i % 4].split(' ');
			pal.forEach((w, k) => ctx.fillText(w, 80, 40 + k * 30));
		}),
	);
	return (
		<group position={p} rotation={rot}>
			<B p={[0, 0.2, 0]} s={[0.28, 0.4, 0.1]} c={COL_CEREAL[i % 4]} />
			<Lamina p={[0, 0.2, 0.0505]} s={[0.28, 0.4]} m={m} />
		</group>
	);
};

const SABORES = ['naranja', 'uva', 'manzana', 'fresa'] as const;

export type DepartamentoProps = {
	/** Luz propia del cuarto (foco del techo): 0 = solo el brillo de la pantalla · 1 = prendida. Por defecto 0.35 (penumbra). */
	luz?: number;
};

/** El depa 4B por dentro: paraíso de niños. Paredes al fondo (z = -3.5) e izquierda (x = -4); abierto a +Z. */
export const Departamento: React.FC<DepartamentoProps> = ({luz = 0.35}) => {
	const frame = useCurrentFrame();
	const l = clamp01(luz);
	const foco = useMatVivo(() => new THREE.MeshStandardMaterial({color: '#fff4dc', emissive: new THREE.Color('#ffd28a'), toneMapped: false}));
	foco.emissiveIntensity = 0.3 + 2.2 * l;
	const pantalla = matMapa('pantallaJuego', texPantallaJuego, {ei: 1.15, tm: false, r: 0.4});
	const parpadeo = 0.85 + 0.15 * Math.sin(frame * 0.35) * Math.sin(frame * 0.13);
	const jugos = useMemo(() => {
		const l2: {p: V3; s: (typeof SABORES)[number]; r: number}[] = [];
		const capas = [
			[5, 3],
			[4, 2],
			[3, 2],
			[1, 1],
		];
		const r = rng(30);
		const dx = 0.19;
		const dz = 0.13;
		capas.forEach(([nx, nz], c) => {
			for (let i = 0; i < nx; i++)
				for (let k = 0; k < nz; k++) l2.push({p: [(i - (nx - 1) / 2) * dx, c * 0.283, (k - (nz - 1) / 2) * dz], s: SABORES[Math.floor(r() * 4)], r: (r() - 0.5) * 0.12});
		});
		return l2;
	}, []);
	const panes = useMemo(() => {
		const r = rng(12);
		return Array.from({length: 12}, (_, i) => ({
			p: [(i % 4) * 0.2 - 0.3 + (r() - 0.5) * 0.05, Math.floor(i / 4) * 0.2, (r() - 0.5) * 0.12] as V3,
			ry: Math.PI / 2 + (r() - 0.5) * 0.4,
		}));
	}, []);
	const juguetes = useMemo(() => {
		const r = rng(88);
		const l2: {p: V3; tipo: number; c: string; ry: number}[] = [];
		const cols = ['#e53935', '#1e88e5', '#fdd835', '#43a047', '#8e24aa', '#fb8c00'];
		while (l2.length < 16) {
			const p: V3 = [(r() - 0.5) * 5.4, 0, -2.2 + r() * 4.6];
			if (Math.hypot(p[0] - CENTRO_DEPTO[0], p[2] - CENTRO_DEPTO[2]) < 1.0) continue;
			if (p[0] < -1.0 && p[2] < -0.9) continue; // fuerte
			if (p[0] > 0.5 && p[2] < -1.0) continue; // tele y puff
			if (Math.hypot(p[0] + 1.3, p[2] - 1.0) < 0.75 || Math.hypot(p[0] - 1.6, p[2] - 1.0) < 0.65 || Math.hypot(p[0] - 2.5, p[2] + 0.4) < 0.6) continue;
			l2.push({p, tipo: Math.floor(r() * 4), c: cols[Math.floor(r() * cols.length)], ry: r() * Math.PI});
		}
		return l2;
	}, []);
	const MURO_H = 2.9;
	return (
		<group>
			{/* piso, tapete y paredes */}
			<mesh geometry={G.caja()} material={matMapa('pisoDepto', () => texMadera(3, 3))} position={[0, -0.05, 0]} scale={[8.2, 0.1, 7.2]} receiveShadow />
			<Cil p={[0.1, 0, 0.4]} r={1.6} h={0.02} c="#e7b8d3" seg={32} />
			<Cil p={[0.1, 0.005, 0.4]} r={1.1} h={0.02} c="#f2d1e3" seg={32} sombra={false} />
			<mesh geometry={G.caja()} material={matMapa('tapizF', () => texTapiz(8, 3))} position={[0, MURO_H / 2, -3.55]} scale={[8.2, MURO_H, 0.1]} receiveShadow />
			<mesh geometry={G.caja()} material={matMapa('tapizL', () => texTapiz(7, 3))} position={[-4.05, MURO_H / 2, 0]} scale={[0.1, MURO_H, 7.2]} receiveShadow />
			<mesh geometry={G.caja()} material={matMapa('tapizR', () => texTapiz(4, 3))} position={[4.05, MURO_H / 2, -1.6]} scale={[0.1, MURO_H, 4]} receiveShadow />
			<B p={[0, 0.07, -3.48]} s={[8.2, 0.14, 0.04]} c="#f4efe6" />
			<B p={[-3.98, 0.07, 0]} s={[0.04, 0.14, 7.2]} c="#f4efe6" />
			{/* ventana de noche con cortinas */}
			<Ventana p={[-1.6, 1.65, -3.5]} w={1.5} h={1.2} vidrio={mat('#1a2550', {e: '#25357a', ei: 0.7})} />
			<B p={[-2.5, 1.55, -3.4]} s={[0.4, 1.7, 0.06]} c="#c0504d" />
			<B p={[-0.7, 1.55, -3.4]} s={[0.4, 1.7, 0.06]} c="#c0504d" />
			{/* foco del techo (cuelga) */}
			<Palo a={[0, MURO_H + 0.3, 0]} b={[0, 2.45, 0]} r={0.01} c="#333333" sombra={false} />
			<Esf p={[0, 2.38, 0]} r={0.09} m={foco} sombra={false} />
			<Cil p={[0, 2.38, 0]} r={0.2} h={0.16} arriba={0.4} c="#f2c14e" o={{lado: THREE.DoubleSide}} sombra={false} />
			{l > 0.01 ? <pointLight position={[0, 2.25, 0]} intensity={9 * l} distance={9} decay={1.4} color="#ffd9a0" castShadow={false} /> : null}

			{/* zona gamer: mueble, tele con juego brillando, consola, puff */}
			<group position={[1.5, 0, -3.0]}>
				<R p={[0, 0.25, 0]} s={[1.9, 0.5, 0.5]} r={0.03} c="#3b3f4a" />
				<R p={[0, 1.0, -0.05]} s={[1.6, 0.95, 0.08]} r={0.03} c="#15171c" />
				<Lamina p={[0, 1.0, -0.005]} s={[1.48, 0.84]} m={pantalla} />
				<R p={[0.55, 0.56, 0.05]} s={[0.36, 0.08, 0.26]} r={0.02} c="#f4f4f4" />
				<B p={[0.55, 0.56, 0.18]} s={[0.25, 0.012, 0.01]} c="#3fd0ff" o={{e: '#3fd0ff', ei: 1.5, tm: false}} sombra={false} />
				{/* luces led debajo */}
				<B p={[0, 0.03, 0.26]} s={[1.8, 0.02, 0.02]} c="#b388ff" o={{e: '#b388ff', ei: 2, tm: false}} sombra={false} />
				<pointLight position={[0, 1.0, 0.7]} intensity={5 * parpadeo} distance={4.5} decay={1.5} color="#7fd4ff" />
			</group>
			<group position={[1.4, 0, -1.6]}>
				<Esf p={[0, 0.26, 0]} r={[0.42, 0.28, 0.42]} c="#ff7043" seg={20} />
				<R p={[0.0, 0.05, 0.6]} s={[0.22, 0.06, 0.14]} r={0.03} c="#222428" rot={[0, 0.4, 0]} />
				<R p={[-0.55, 0.05, 0.3]} s={[0.22, 0.06, 0.14]} r={0.03} c="#e53935" rot={[0, -0.7, 0]} />
			</group>

			{/* fuerte de cojines con cobija y bandera */}
			<group position={[-2.0, 0, -2.0]} rotation={[0, 0.3, 0]}>
				{[
					{p: [-0.75, 0.33, 0] as V3, r: [0, Math.PI / 2, 0.05] as V3, c: '#4db6ac'},
					{p: [0.75, 0.33, 0] as V3, r: [0, Math.PI / 2, -0.05] as V3, c: '#f06292'},
					{p: [-0.3, 0.33, -0.7] as V3, r: [0.05, 0, 0] as V3, c: '#ffb74d'},
					{p: [0.32, 0.33, -0.7] as V3, r: [0.05, 0, 0] as V3, c: '#9575cd'},
					{p: [-0.55, 0.33, 0.68] as V3, r: [-0.05, 0.2, 0] as V3, c: '#4fc3f7'},
				].map((c, i) => (
					<R key={i} p={c.p} s={[0.62, 0.66, 0.2]} r={0.08} c={c.c} rot={c.r} />
				))}
				<R p={[0.0, 0.08, 0]} s={[1.3, 0.16, 1.2]} r={0.06} c="#aed581" />
				<mesh geometry={G.redonda(1.9, 0.05, 1.7, 0.02)} material={matMapa('cobija', texCobija, {lado: THREE.DoubleSide})} position={[0, 0.72, 0]} rotation={[0.06, 0, -0.05]} castShadow receiveShadow />
				<Palo a={[0.6, 0.7, -0.5]} b={[0.6, 1.45, -0.5]} r={0.015} c="#8d6e63" />
				<mesh geometry={G.plano()} material={mat('#ff5252', {lado: THREE.DoubleSide})} position={[0.78, 1.33, -0.5]} scale={[0.36, 0.22, 1]} castShadow />
				<Lamina
					p={[0.15, 0.5, 0.84]}
					s={[0.6, 0.32]}
					rot={[0, 0, -0.06]}
					m={matMapa('noAdultos', () => texLetrero('NO ADULTOS', {fondo: '#d7b98a', tinta: '#c62828', w: 320, h: 170, tam: 50, fuente: FUENTE}))}
				/>
				<Cil p={[0.1, 0.16, 0.2]} r={0.05} h={0.25} c="#fdd835" rot={[0, 0, Math.PI / 2]} />
			</group>

			{/* pirámide de 30 cajas de jugo */}
			<group position={[-1.3, 0, 1.0]} rotation={[0, 0.35, 0]}>
				{jugos.map((j, i) => (
					<CajaJugo key={i} position={j.p} rotationY={j.r} escala={2} sabor={j.s} popote={j.p[1] > 0.8} />
				))}
			</group>
			{/* cajas vacías tiradas */}
			<CajaJugo position={[-0.5, 0.06, 1.8]} rotation={[0, 0.8, Math.PI / 2]} escala={2} sabor="uva" />
			<CajaJugo position={[-2.1, 0.06, 1.6]} rotation={[0, -0.4, Math.PI / 2]} escala={2} sabor="fresa" />

			{/* montaña de 12 bolsas de pan */}
			<group position={[1.6, 0, 1.0]} rotation={[0, -0.35, 0]}>
				{panes.map((b, i) => (
					<BolsaPan key={i} position={b.p} rotationY={b.ry} escala={1.3} />
				))}
			</group>

			{/* cereales + plato con cuchara */}
			<group position={[0.5, 0, -2.6]}>
				<CajaCereal p={[-0.9, 0, 0]} i={0} rot={[0, 0.2, 0]} />
				<CajaCereal p={[-0.55, 0, 0.1]} i={1} rot={[0, -0.15, 0]} />
				<CajaCereal p={[-0.75, 0.05, 0.45]} i={2} rot={[-Math.PI / 2, 0, 0.5]} />
			</group>
			<group position={[2.0, 0, 0.0]}>
				<CajaCereal p={[0, 0, 0]} i={3} rot={[0, -0.7, 0]} />
				<CajaCereal p={[0.0, 0.05, 0.4]} i={0} rot={[-Math.PI / 2, 0, 1.2]} />
			</group>
			<group position={[0.7, 0, 1.9]}>
				<Cil p={[0, 0, 0]} r={0.14} h={0.08} arriba={1.5} c="#ffffff" seg={20} />
				<Cil p={[0, 0.06, 0]} r={0.17} h={0.01} c="#f1d18a" seg={20} sombra={false} />
				<Palo a={[0.05, 0.07, 0]} b={[0.24, 0.12, 0.05]} r={0.012} c="#cfd4da" />
			</group>

			{/* juguetes regados */}
			{juguetes.map((j, i) => (
				<group key={i} position={j.p} rotation={[0, j.ry, 0]}>
					{j.tipo === 0 ? <Esf p={[0, 0.11, 0]} r={0.11} c={j.c} /> : null}
					{j.tipo === 1 ? (
						<group>
							<R p={[0, 0.06, 0]} s={[0.12, 0.12, 0.12]} r={0.015} c={j.c} />
							<R p={[0.1, 0.06, 0.05]} s={[0.12, 0.12, 0.12]} r={0.015} c="#1e88e5" />
							<R p={[0.05, 0.18, 0.02]} s={[0.12, 0.12, 0.12]} r={0.015} c="#fdd835" />
						</group>
					) : null}
					{j.tipo === 2 ? (
						<group>
							<R p={[0, 0.08, 0]} s={[0.3, 0.09, 0.15]} r={0.03} c={j.c} />
							<R p={[-0.02, 0.15, 0]} s={[0.15, 0.07, 0.13]} r={0.03} c={j.c} />
							{[
								[-0.1, 0.08],
								[0.1, 0.08],
								[-0.1, -0.08],
								[0.1, -0.08],
							].map(([x, z], k) => (
								<Cil key={k} p={[x, 0.04, z]} r={0.035} h={0.025} c="#222222" rot={[Math.PI / 2, 0, 0]} seg={12} />
							))}
						</group>
					) : null}
					{j.tipo === 3 ? (
						<group>
							<Esf p={[0, 0.12, 0]} r={[0.12, 0.13, 0.1]} c="#a1745a" />
							<Esf p={[0, 0.3, 0]} r={0.09} c="#a1745a" />
							<Esf p={[-0.07, 0.38, 0]} r={0.035} c="#a1745a" />
							<Esf p={[0.07, 0.38, 0]} r={0.035} c="#a1745a" />
						</group>
					) : null}
				</group>
			))}

			{/* perchero con sombrero y bufanda + banquito */}
			<group position={[2.75, 0, -0.6]}>
				<Cil p={[0, 0, 0]} r={0.22} h={0.04} c="#5d4037" seg={16} />
				<Cil p={[0, 0, 0]} r={0.03} h={1.85} c="#6d4c41" seg={10} />
				{[0, 1.6, 3.2, 4.8].map((ang, i) => (
					<Palo key={i} a={[0, 1.72, 0]} b={[Math.cos(ang) * 0.2, 1.84, Math.sin(ang) * 0.2]} r={0.015} c="#6d4c41" />
				))}
				<group position={[0.0, 1.9, 0]} rotation={[0.1, 0, 0.12]}>
					<Cil p={[0, 0, 0]} r={0.24} h={0.03} c="#4e342e" seg={20} />
					<Cil p={[0, 0, 0]} r={0.14} h={0.17} arriba={0.85} c="#4e342e" seg={20} />
					<Cil p={[0, 0.03, 0]} r={0.145} h={0.04} c="#212121" seg={20} sombra={false} />
				</group>
				<R p={[-0.18, 1.45, 0.05]} s={[0.1, 0.55, 0.06]} r={0.03} c="#e53935" rot={[0, 0, 0.1]} />
				<R p={[-0.1, 1.45, 0.12]} s={[0.1, 0.5, 0.06]} r={0.03} c="#fdd835" rot={[0, 0, -0.05]} />
			</group>
			<group position={[2.3, 0, -0.05]} rotation={[0, -0.5, 0]}>
				<R p={[0, 0.12, 0]} s={[0.5, 0.24, 0.42]} r={0.04} c="#29b6f6" />
				<R p={[0, 0.35, -0.1]} s={[0.5, 0.22, 0.22]} r={0.04} c="#29b6f6" />
				<B p={[0, 0.465, -0.1]} s={[0.4, 0.01, 0.16]} c="#0277bd" sombra={false} />
			</group>
		</group>
	);
};

// ============================================================
// 4. Escalera
// ============================================================
const ESC_NIVELES = 4; // tramos dobles: del piso 1 (y=0) al 5 (y=12)
const ESC_X = 0.95; // centro x de cada tramo
const ESC_ANCHO = 1.0;
/** Puntos por el centro de la escalera, de arriba (piso 5, y=12) hacia abajo (piso 1, y=0). Invierte el arreglo para subir. */
export const TRAMOS: V3[] = (() => {
	const l: V3[] = [];
	for (let k = ESC_NIVELES - 1; k >= 0; k--) {
		const y1 = PISO_H * (k + 1);
		const ym = PISO_H * k + 1.5;
		const y0 = PISO_H * k;
		l.push([0, y1, 2.2], [-ESC_X, y1, 1.5], [-ESC_X, ym, -1.5], [0, ym, -2.2], [ESC_X, ym, -1.5], [ESC_X, y0, 1.5]);
	}
	l.push([0, 0, 2.2]);
	return l;
})();

/** Cubo de escalera en zigzag (piso 1 → 5). Tramos a x = ±0.95 con hueco al centro; descansos en z ≈ -2.2 y pisos en z ≈ +2.2. */
export const Escalera: React.FC = () => {
	const {escalones, losas, postes} = useMemo(() => {
		const e: Inst[] = [];
		const ls: {p: V3; s: V3; r: V3}[] = [];
		const ps: Inst[] = [];
		const ang = Math.atan2(1.5, 3);
		const largo = Math.hypot(1.5, 3);
		for (let k = 0; k < ESC_NIVELES; k++) {
			const y0 = PISO_H * k;
			for (const lado of [1, -1]) {
				const x = lado * ESC_X;
				const base = lado === 1 ? y0 : y0 + 1.5;
				for (let i = 0; i < 10; i++) {
					const z = lado === 1 ? 1.5 - 0.3 * (i + 0.5) : -1.5 + 0.3 * (i + 0.5);
					e.push({p: [x, base + 0.15 * i + 0.075, z], s: [ESC_ANCHO, 0.15, 0.3]});
					if (i % 3 === 0) ps.push({p: [lado * (ESC_X - ESC_ANCHO / 2 + 0.04), base + 0.15 * (i + 1) + 0.45, z], s: [0.04, 0.9, 0.04]});
				}
				ls.push({p: [x, base + 0.75 - 0.18, 0], s: [ESC_ANCHO, 0.12, largo], r: [lado === 1 ? ang : -ang, 0, 0]});
			}
		}
		return {escalones: e, losas: ls, postes: ps};
	}, []);
	const matEsc = mat('#c7c9cc', {r: 0.85});
	const ROJO = '#d84a3a';
	const MURO_BAJO = '#6fa78e';
	const MURO_ALTO = '#eee6d2';
	const altoTotal = PISO_H * ESC_NIVELES + 3;
	return (
		<group>
			{/* piso de planta baja */}
			<mesh geometry={G.caja()} material={matMapa('pisoEsc', () => texBaldosa('esc', 6, 8, '#dcd6cc', '#bfb8ab', '#a8a093'))} position={[0, -0.05, 0]} scale={[3.2, 0.1, 6.2]} receiveShadow />
			<Instancias items={escalones} m={matEsc} g={G.redonda(1, 1, 1, 0.04)} />
			{/* narices amarillas */}
			<Instancias items={escalones.map((s) => ({p: [s.p[0], s.p[1] + 0.074, s.p[2] + (s.p[0] > 0 ? 0.13 : -0.13)] as V3, s: [ESC_ANCHO * 0.98, 0.012, 0.04] as V3}))} m={mat('#f2c230')} sombra={false} />
			{losas.map((l, i) => (
				<mesh key={i} geometry={G.caja()} material={matEsc} position={l.p} rotation={l.r} scale={l.s} castShadow receiveShadow />
			))}
			{/* descansos y pisos */}
			{Array.from({length: ESC_NIVELES}, (_, k) => (
				<group key={k}>
					<B p={[0, PISO_H * k + 1.5 - 0.1, -2.2]} s={[2.9, 0.2, 1.4]} c="#c7c9cc" />
					<B p={[0, PISO_H * (k + 1) - 0.1, 2.2]} s={[2.9, 0.2, 1.4]} c="#c7c9cc" />
				</group>
			))}
			{/* barandales rojos del hueco */}
			<Instancias items={postes} m={mat(ROJO, {r: 0.5})} />
			{Array.from({length: ESC_NIVELES}, (_, k) => {
				const y0 = PISO_H * k;
				const xi = ESC_X - ESC_ANCHO / 2 + 0.04;
				return (
					<group key={k}>
						<Palo a={[xi, y0 + 0.95, 1.5]} b={[xi, y0 + 1.5 + 0.95, -1.5]} r={0.035} c={ROJO} />
						<Palo a={[-xi, y0 + 1.5 + 0.95, -1.5]} b={[-xi, y0 + 3 + 0.95, 1.5]} r={0.035} c={ROJO} />
						<Palo a={[-xi, y0 + 1.5 + 0.95, -1.5]} b={[xi, y0 + 1.5 + 0.95, -1.5]} r={0.035} c={ROJO} />
						<Palo a={[-xi, y0 + 3 + 0.95, 1.5]} b={[xi, y0 + 3 + 0.95, 1.5]} r={0.035} c={ROJO} />
						<Palo a={[-xi, y0 + 3, 1.5]} b={[-xi, y0 + 3.95, 1.5]} r={0.025} c={ROJO} />
						<Palo a={[xi, y0 + 3, 1.5]} b={[xi, y0 + 3.95, 1.5]} r={0.025} c={ROJO} />
						<Palo a={[-xi, y0 + 1.5, -1.5]} b={[-xi, y0 + 2.45, -1.5]} r={0.025} c={ROJO} />
						<Palo a={[xi, y0 + 1.5, -1.5]} b={[xi, y0 + 2.45, -1.5]} r={0.025} c={ROJO} />
					</group>
				);
			})}
			{/* muros (bicolor) */}
			{[
				{p: [-1.5, 0, 0] as V3, s: [0.1, 0, 6.2] as V3},
				{p: [1.5, 0, 0] as V3, s: [0.1, 0, 6.2] as V3},
				{p: [0, 0, -3.0] as V3, s: [3.1, 0, 0.1] as V3},
			].map((w, i) => (
				<group key={i}>
					<B p={[w.p[0], altoTotal / 2, w.p[2]]} s={[w.s[0], altoTotal, w.s[2]]} c={MURO_ALTO} o={{r: 0.9}} />
					{Array.from({length: ESC_NIVELES + 1}, (_, k) => (
						<B
							key={k}
							p={[w.p[0] * 0.995, PISO_H * k + 0.55, w.p[2] * 0.995]}
							s={[Math.max(w.s[0], 0.02) + 0.01, 1.1, Math.max(w.s[2], 0.02) + 0.01]}
							c={MURO_BAJO}
							sombra={false}
						/>
					))}
				</group>
			))}
			{/* número de piso: en la pared izquierda y pintado en el piso de cada nivel */}
			{Array.from({length: ESC_NIVELES + 1}, (_, k) => {
				const num = String(k + 1);
				const m = matMapa(`piso${num}`, () => texLetrero(num, {fondo: '#ffffff', tinta: '#1d2733', marco: '#d84a3a', w: 256, h: 256, tam: 170, sub: 'PISO'}));
				const mPiso = matMapa(`pisoSuelo${num}`, () =>
					lienzo(256, 256, (ctx) => {
						ctx.fillStyle = '#f2c230';
						ctx.beginPath();
						ctx.arc(128, 128, 120, 0, Math.PI * 2);
						ctx.fill();
						ctx.fillStyle = '#1d2733';
						ctx.font = `170px ${FUENTE}`;
						ctx.textAlign = 'center';
						ctx.textBaseline = 'middle';
						ctx.fillText(num, 128, 138);
					}),
				);
				const y = PISO_H * k;
				return (
					<group key={k}>
						<Lamina p={[-1.44, y + 1.7, 2.3]} s={[0.6, 0.6]} rot={[0, Math.PI / 2, 0]} m={m} />
						<Lamina p={[1.44, y + 1.7, 2.3]} s={[0.6, 0.6]} rot={[0, -Math.PI / 2, 0]} m={m} />
						<mesh geometry={G.plano()} position={[0.55, y + 0.006, 2.3]} rotation={[-Math.PI / 2, 0, 0]} scale={[0.75, 0.75, 1]} receiveShadow>
							<meshStandardMaterial map={(mPiso as THREE.MeshStandardMaterial).map} transparent alphaTest={0.5} />
						</mesh>
						{/* puerta al pasillo del piso */}
						<group position={[-1.44, y, 1.45]}>
							<B p={[0, 1.1, 0]} s={[0.06, 2.2, 0.95]} c="#8c5a3c" />
							<B p={[0.02, 1.1, 0]} s={[0.06, 2.32, 1.07]} c="#f2ede3" sombra={false} />
							<Esf p={[0.07, 1.05, 0.35]} r={0.04} c="#d9b44a" o={{m: 0.8, r: 0.3}} />
						</group>
						{/* lámpara de pared */}
						<R p={[0, y + 2.6, -2.93]} s={[0.5, 0.14, 0.1]} r={0.04} c="#ffffff" o={{e: '#fff3d6', ei: 1.3, tm: false}} sombra={false} />
					</group>
				);
			})}
			{/* puerta a la azotea arriba */}
			<group position={[0, PISO_H * ESC_NIVELES, 2.95]}>
				<B p={[0, 1.1, 0]} s={[1.0, 2.2, 0.06]} c="#5d6b78" />
				<Lamina p={[0, 2.5, 0.04]} s={[0.9, 0.3]} m={matMapa('azoteaLetrero', () => texLetrero('AZOTEA ↑', {fondo: '#2e7d32', tinta: '#ffffff', w: 300, h: 100, tam: 54}))} />
			</group>
		</group>
	);
};

// ============================================================
// 5. Azotea de noche
// ============================================================
/** Junto al pretil del frente (z = 5): donde se paran los personajes al borde. */
export const BORDE_AZOTEA: V3 = [0, 0, 4.3];

/** Azotea de noche: impermeabilizante rojo, pretil, tinacos, antenas, tendedero con ropa, caseta y ciudad lejana. */
export const Azotea: React.FC = () => {
	const frame = useCurrentFrame();
	const ciudad = useMemo(() => {
		const r = rng(404);
		const l: {p: V3; s: V3; v: number}[] = [];
		for (let i = 0; i < 70; i++) {
			const ang = (i / 70) * Math.PI * 2 + r() * 0.05;
			const d = 34 + r() * 40;
			const w = 4 + r() * 8;
			const h = 8 + r() * 34;
			l.push({p: [Math.cos(ang) * d, -22 + h / 2, Math.sin(ang) * d], s: [w, h, w * (0.7 + r() * 0.6)], v: i % 4});
		}
		return l;
	}, []);
	const matsCiudad = useMemo(
		() =>
			[0, 1, 2, 3].map((v) => {
				const t = texVentanasCiudad(v);
				t.wrapS = THREE.RepeatWrapping;
				t.wrapT = THREE.RepeatWrapping;
				t.repeat.set(1, 2);
				return new THREE.MeshStandardMaterial({color: '#ffffff', map: t, emissive: new THREE.Color('#ffffff'), emissiveMap: t, emissiveIntensity: 0.85, roughness: 0.9});
			}),
		[],
	);
	const ropa = useMemo(() => {
		const r = rng(55);
		const cols = ['#ef5350', '#42a5f5', '#ffee58', '#66bb6a', '#ffffff', '#ab47bc', '#ffa726'];
		return Array.from({length: 9}, (_, i) => ({x: -5.6 + i * 0.85 + (r() - 0.5) * 0.1, tipo: Math.floor(r() * 3), c: cols[i % cols.length], fase: r() * 6}));
	}, []);
	const foco = mat('#fff3d6', {e: '#ffc46b', ei: 2.5, tm: false});
	const flecha = (x: number) => {
		const t = (x + 6) / 8.6;
		return 2.05 - 0.22 * Math.sin(Math.PI * t);
	};
	return (
		<group>
			<Cielo noche={1} nubes={false} luna={[30, 52, -110]} />
			{/* ciudad lejana (más abajo que la azotea) */}
			<B p={[0, -22.2, 0]} s={[300, 0.4, 300]} c="#0d1226" sombra={false} />
			{ciudad.map((b, i) => (
				<mesh key={i} geometry={G.caja()} material={matsCiudad[b.v]} position={b.p} scale={b.s} />
			))}
			{/* losa y pretil */}
			<mesh geometry={G.caja()} material={matMapa('imperme', () => texImperme(8, 6))} position={[0, -0.15, -1]} scale={[18, 0.3, 12]} receiveShadow />
			<B p={[0, -11, -1]} s={[17.8, 21.7, 11.8]} c="#c9a98c" sombra={false} />
			{[
				{p: [0, 0.45, 4.9] as V3, s: [18, 0.9, 0.25] as V3},
				{p: [0, 0.45, -6.9] as V3, s: [18, 0.9, 0.25] as V3},
				{p: [-8.9, 0.45, -1] as V3, s: [0.25, 0.9, 12] as V3},
				{p: [8.9, 0.45, -1] as V3, s: [0.25, 0.9, 12] as V3},
			].map((w, i) => (
				<group key={i}>
					<B p={w.p} s={w.s} c="#d9cbb7" />
					<B p={[w.p[0], 0.93, w.p[2]]} s={[w.s[0] + 0.1, 0.06, w.s[2] + 0.1]} c="#ece3d4" />
				</group>
			))}
			{/* caseta de la escalera con foco */}
			<group position={[-5.6, 0, -4.6]}>
				<B p={[0, 1.35, 0]} s={[2.6, 2.7, 2.4]} c="#e2d3bd" />
				<B p={[0, 2.78, 0]} s={[2.8, 0.16, 2.6]} c="#c2b29b" />
				<B p={[0.2, 1.05, 1.22]} s={[0.95, 2.1, 0.06]} c="#5d6b78" />
				<Esf p={[0.55, 1.05, 1.27]} r={0.04} c="#d9b44a" />
				<Esf p={[0.2, 2.35, 1.32]} r={0.08} m={foco} sombra={false} />
				<pointLight position={[0.2, 2.25, 1.6]} intensity={6} distance={7} decay={1.6} color="#ffc46b" />
			</group>
			{/* tinacos negros sobre base */}
			<group position={[5.5, 0, -4.8]}>
				<B p={[0.8, 0.3, 0]} s={[3.4, 0.6, 1.8]} c="#bdb1a0" />
				{[-0.0, 1.6].map((x, i) => (
					<group key={i} position={[x, 0.6, 0]}>
						<Cil p={[0, 0, 0]} r={0.75} h={1.5} arriba={0.92} c="#222429" seg={24} o={{r: 0.45}} />
						<Cil p={[0, 1.5, 0]} r={0.42} h={0.12} c="#2e3036" seg={20} />
						<Instancias items={[0.4, 0.8, 1.2].map((y) => ({p: [0, y, 0] as V3, s: [1.49 - y * 0.08, 0.03, 1.49 - y * 0.08] as V3}))} m={mat('#30333a')} g={G.cil(24)} sombra={false} />
					</group>
				))}
			</group>
			{/* antenas y parabólica */}
			{[
				[1.5, -6.0, 3.6],
				[-1.8, -5.5, 2.8],
			].map(([x, z, h], i) => (
				<group key={i} position={[x, 0, z]}>
					<Cil p={[0, 0, 0]} r={0.12} h={0.15} c="#777d86" seg={10} />
					<Palo a={[0, 0, 0]} b={[0, h, 0]} r={0.035} c="#9aa1aa" />
					{[0.75, 0.85, 0.95].map((k, j) => (
						<Palo key={j} a={[-0.5 + j * 0.1, h * k, 0]} b={[0.5 - j * 0.1, h * k, 0]} r={0.018} c="#9aa1aa" />
					))}
					<Palo a={[0, h * 0.95, -0.4]} b={[0, h * 0.95, 0.4]} r={0.018} c="#9aa1aa" />
					<Esf p={[0, h + 0.05, 0]} r={0.06} c="#ff3b30" o={{e: '#ff3b30', ei: 2 * (0.5 + 0.5 * Math.sin(frame * 0.2 + i * 2)), tm: false}} sombra={false} />
				</group>
			))}
			<group position={[7.6, 0, 0.5]} rotation={[0, -0.9, 0]}>
				<Palo a={[0, 0, 0]} b={[0, 1.3, 0]} r={0.04} c="#9aa1aa" />
				<group position={[0, 1.45, 0]} rotation={[-0.6, 0, 0]}>
					<mesh geometry={G.cono(0.18, 24)} material={mat('#e8eaee', {lado: THREE.DoubleSide})} scale={[1.1, 0.25, 1.1]} castShadow />
				</group>
			</group>
			{/* tendedero con ropa que se mece */}
			<Palo a={[-6, 0, -1.2]} b={[-6, 2.1, -1.2]} r={0.04} c="#8d939b" />
			<Palo a={[2.6, 0, -1.2]} b={[2.6, 2.1, -1.2]} r={0.04} c="#8d939b" />
			{Array.from({length: 8}, (_, i) => {
				const xa = -6 + i * 1.075;
				const xb = xa + 1.075;
				return <Palo key={i} a={[xa, flecha(xa), -1.2]} b={[xb, flecha(xb), -1.2]} r={0.008} c="#e6e6e6" sombra={false} />;
			})}
			{ropa.map((p, i) => {
				const y = flecha(p.x);
				const vaiven = 0.12 * Math.sin(frame * 0.09 + p.fase);
				return (
					<group key={i} position={[p.x, y, -1.2]} rotation={[vaiven, 0, 0]}>
						{p.tipo === 0 ? (
							<group>
								<B p={[0, -0.33, 0]} s={[0.5, 0.6, 0.02]} c={p.c} />
								<B p={[0, -0.12, 0]} s={[0.78, 0.2, 0.02]} c={p.c} />
							</group>
						) : null}
						{p.tipo === 1 ? <B p={[0, -0.4, 0]} s={[0.6, 0.78, 0.015]} c={p.c} /> : null}
						{p.tipo === 2 ? (
							<group>
								<B p={[-0.08, -0.15, 0]} s={[0.1, 0.28, 0.03]} c={p.c} />
								<B p={[0.1, -0.15, 0]} s={[0.1, 0.28, 0.03]} c={p.c} />
							</group>
						) : null}
						<B p={[0, 0.0, 0]} s={[0.03, 0.06, 0.04]} c="#f2c230" sombra={false} />
					</group>
				);
			})}
			{/* macetas y cubeta */}
			<Maceta p={[7.8, 0, 4.2]} tipo="arbusto" escala={1.6} semilla={91} />
			<Cil p={[-7.6, 0, 3.8]} r={0.22} h={0.38} arriba={1.2} c="#1e88e5" seg={16} />
		</group>
	);
};

// ============================================================
// 6. Luces por escena
// ============================================================
export type PresetLuces = 'dia' | 'noche' | 'interior' | 'pasillo' | 'azotea';
export type LucesProps = {
	preset: PresetLuces;
	/** Centro del área con sombras (por defecto el origen; en la escalera usa [0, 6, 0]). */
	centro?: V3;
	/** Medio lado del área de sombras. */
	alcance?: number;
	/** Pinta fondo y niebla. Por defecto true. */
	fondo?: boolean;
	sombras?: boolean;
};

type ConfLuz = {
	fondo: string;
	niebla: [number, number];
	cielo: string;
	suelo: string;
	hemi: number;
	amb: number;
	sol: {pos: V3; color: string; i: number};
	relleno: {pos: V3; color: string; i: number};
	alcance: number;
};
const CONF: Record<PresetLuces, ConfLuz> = {
	dia: {
		fondo: '#bfe0fa',
		niebla: [70, 220],
		cielo: '#eaf5ff',
		suelo: '#b7a98f',
		hemi: 1.15,
		amb: 0.25,
		sol: {pos: [14, 26, 20], color: '#fff6e6', i: 2.3},
		relleno: {pos: [-10, 8, -12], color: '#cfe6ff', i: 0.5},
		alcance: 24,
	},
	noche: {
		fondo: '#0d1430',
		niebla: [45, 180],
		cielo: '#5a6cc8',
		suelo: '#141228',
		hemi: 0.5,
		amb: 0.06,
		sol: {pos: [-14, 24, 16], color: '#9fb2ff', i: 0.75},
		relleno: {pos: [8, 12, -24], color: '#8fa3e8', i: 0.5},
		alcance: 24,
	},
	interior: {
		fondo: '#1b1620',
		niebla: [14, 40],
		cielo: '#ffe2bd',
		suelo: '#3a2c2a',
		hemi: 0.55,
		amb: 0.12,
		sol: {pos: [2.5, 6, 6], color: '#ffe0b0', i: 1.15},
		relleno: {pos: [-3, 3, -6], color: '#6f86ff', i: 0.45},
		alcance: 6,
	},
	pasillo: {
		fondo: '#2a2f38',
		niebla: [16, 45],
		cielo: '#f3f8ff',
		suelo: '#b9b2a4',
		hemi: 1.05,
		amb: 0.22,
		sol: {pos: [2, 9, 5], color: '#f4f8ff', i: 1.5},
		relleno: {pos: [-4, 3, 6], color: '#fff1d8', i: 0.35},
		alcance: 8,
	},
	azotea: {
		fondo: '#0b1130',
		niebla: [40, 130],
		cielo: '#5a6fc4',
		suelo: '#2a1e28',
		hemi: 0.85,
		amb: 0.16,
		sol: {pos: [10, 18, -12], color: '#b4c4ff', i: 1.4},
		relleno: {pos: [-6, 5, 12], color: '#ffc98a', i: 0.35},
		alcance: 12,
	},
};

/** Luces + fondo + niebla por escena. Sombras suaves (PCFSoft, la del ThreeCanvas `shadows`). */
export const Luces: React.FC<LucesProps> = ({preset, centro = [0, 0, 0], alcance, fondo = true, sombras = true}) => {
	const c = CONF[preset];
	const a = alcance ?? c.alcance;
	const objetivo = useMemo(() => new THREE.Object3D(), []);
	objetivo.position.set(...centro);
	objetivo.updateMatrixWorld();
	const pos: V3 = [centro[0] + c.sol.pos[0], centro[1] + c.sol.pos[1], centro[2] + c.sol.pos[2]];
	return (
		<>
			{fondo ? <color attach="background" args={[c.fondo]} /> : null}
			{fondo ? <fog attach="fog" args={[c.fondo, c.niebla[0], c.niebla[1]]} /> : null}
			<hemisphereLight args={[c.cielo, c.suelo, c.hemi]} />
			<ambientLight intensity={c.amb} />
			<primitive object={objetivo} />
			<directionalLight
				position={pos}
				target={objetivo}
				intensity={c.sol.i}
				color={c.sol.color}
				castShadow={sombras}
				shadow-mapSize={[2048, 2048]}
				shadow-camera-left={-a}
				shadow-camera-right={a}
				shadow-camera-top={a}
				shadow-camera-bottom={-a}
				shadow-camera-near={0.5}
				shadow-camera-far={a * 6}
				shadow-bias={-0.0005}
				shadow-normalBias={0.04}
				shadow-radius={5}
			/>
			<directionalLight position={[centro[0] + c.relleno.pos[0], centro[1] + c.relleno.pos[1], centro[2] + c.relleno.pos[2]]} intensity={c.relleno.i} color={c.relleno.color} />
		</>
	);
};

// ============================================================
// 7. Props chicos (base y = 0)
// ============================================================
export type PropProps = {position?: V3; rotation?: V3; rotationY?: number; escala?: number};
const rotDe = (rotation?: V3, rotationY?: number): V3 => rotation ?? [0, rotationY ?? 0, 0];

/** Binoculares acostados (lentes hacia +Z). ≈ 0.2 de ancho. */
export const Binoculares: React.FC<PropProps> = ({position = [0, 0, 0], rotation, rotationY, escala = 1}) => (
	<group position={position} rotation={rotDe(rotation, rotationY)} scale={escala}>
		{[-1, 1].map((s) => (
			<group key={s} position={[s * 0.048, 0.042, 0]}>
				<group rotation={[Math.PI / 2, 0, 0]}>
					<mesh geometry={G.cil(20)} material={mat('#2b2e35', {r: 0.5})} position={[0, 0.02, 0]} scale={[0.084, 0.13, 0.084]} castShadow />
					<mesh geometry={G.cil(20)} material={mat('#3a3e47', {r: 0.4})} position={[0, 0.095, 0]} scale={[0.09, 0.02, 0.09]} castShadow />
					<mesh geometry={G.cil(16)} material={mat('#1d1f24')} position={[0, -0.07, 0]} scale={[0.05, 0.05, 0.05]} castShadow />
					<mesh geometry={G.cil(20)} material={mat('#5ab0ff', {r: 0.05, m: 0.6, e: '#2a6fb8', ei: 0.3})} position={[0, 0.106, 0]} scale={[0.07, 0.004, 0.07]} />
				</group>
			</group>
		))}
		<R p={[0, 0.045, 0]} s={[0.06, 0.03, 0.07]} r={0.012} c="#c9a24a" />
		<Cil p={[0, 0.058, -0.02]} r={0.012} h={0.02} c="#c9a24a" seg={10} />
	</group>
);

/** Libreta de espiral acostada con "CASO 4B" en la portada. 0.18 × 0.24. */
export const Libreta: React.FC<PropProps & {color?: string}> = ({position = [0, 0, 0], rotation, rotationY, escala = 1, color = '#d84a3a'}) => {
	const portada = matMapa('libretaPortada', () =>
		lienzo(180, 240, (ctx) => {
			ctx.fillStyle = 'rgba(0,0,0,0)';
			ctx.clearRect(0, 0, 180, 240);
			ctx.fillStyle = '#fff8e1';
			ctx.fillRect(30, 50, 130, 80);
			ctx.fillStyle = '#1d2733';
			ctx.font = `28px ${FUENTE}`;
			ctx.textAlign = 'center';
			ctx.fillText('CASO', 95, 85);
			ctx.fillText('4B', 95, 118);
			ctx.fillStyle = '#ffd23f';
			ctx.font = `38px ${FUENTE}`;
			ctx.fillText('?', 95, 200);
		}),
	);
	return (
		<group position={position} rotation={rotDe(rotation, rotationY)} scale={escala}>
			<R p={[0.005, 0.012, 0]} s={[0.17, 0.018, 0.23]} r={0.004} c="#fbfbf7" />
			<R p={[0.005, 0.025, 0]} s={[0.18, 0.008, 0.24]} r={0.003} c={color} />
			<mesh geometry={G.plano()} position={[0.005, 0.0295, 0]} rotation={[-Math.PI / 2, 0, 0]} scale={[0.18, 0.24, 1]}>
				<meshStandardMaterial map={(portada as THREE.MeshStandardMaterial).map} transparent />
			</mesh>
			<Instancias
				items={Array.from({length: 9}, (_, i) => ({p: [-0.085, 0.017, -0.1 + i * 0.025] as V3, s: [1, 1, 1] as V3, r: [0, Math.PI / 2, 0] as V3}))}
				m={mat('#b0b6bf', {m: 0.7, r: 0.3})}
				g={G.toro(0.012, 0.0025)}
				sombra={false}
			/>
		</group>
	);
};

/** Regadera verde azulado (pico hacia +X). ≈ 0.35 de alto. */
export const Regadera: React.FC<PropProps & {color?: string}> = ({position = [0, 0, 0], rotation, rotationY, escala = 1, color = '#2fb39a'}) => (
	<group position={position} rotation={rotDe(rotation, rotationY)} scale={escala}>
		<Cil p={[0, 0, 0]} r={0.11} h={0.21} arriba={0.85} c={color} seg={24} o={{r: 0.4}} />
		<Cil p={[0, 0.21, 0]} r={0.075} h={0.025} c={mezcla(color, '#ffffff', 0.25)} seg={20} />
		<Palo a={[0.08, 0.05, 0]} b={[0.27, 0.27, 0]} r={0.016} c={color} />
		<group position={[0.28, 0.285, 0]} rotation={[0, 0, -0.7]}>
			<mesh geometry={G.cono(0.35, 16)} material={mat(mezcla(color, '#000000', 0.15))} scale={[0.07, 0.05, 0.07]} castShadow />
		</group>
		<mesh geometry={G.toro(0.085, 0.013, Math.PI)} material={mat(color, {r: 0.4})} position={[-0.04, 0.2, 0]} rotation={[0, 0, Math.PI / 2 - 0.3]} castShadow />
	</group>
);

const COL_JUGO: Record<(typeof SABORES)[number], [string, string]> = {
	naranja: ['#ff9800', '#ffe0b2'],
	uva: ['#7e57c2', '#ede7f6'],
	manzana: ['#66bb6a', '#e8f5e9'],
	fresa: ['#ec407a', '#fce4ec'],
};

/** Caja de jugo con popote. 0.09 × 0.14 × 0.06 (frente a +Z). */
export const CajaJugo: React.FC<PropProps & {sabor?: (typeof SABORES)[number]; popote?: boolean}> = ({position = [0, 0, 0], rotation, rotationY, escala = 1, sabor = 'naranja', popote = true}) => {
	const [c, claro] = COL_JUGO[sabor];
	const etiqueta = matMapa(`jugo${sabor}`, () =>
		lienzo(96, 150, (ctx) => {
			ctx.fillStyle = claro;
			ctx.fillRect(0, 0, 96, 150);
			ctx.fillStyle = c;
			ctx.fillRect(0, 0, 96, 34);
			ctx.fillRect(0, 128, 96, 22);
			ctx.beginPath();
			ctx.arc(48, 82, 26, 0, Math.PI * 2);
			ctx.fill();
			ctx.fillStyle = '#4caf50';
			ctx.beginPath();
			ctx.ellipse(56, 54, 9, 5, -0.6, 0, Math.PI * 2);
			ctx.fill();
			ctx.fillStyle = '#ffffff';
			ctx.font = `20px ${FUENTE}`;
			ctx.textAlign = 'center';
			ctx.fillText('JUGO', 48, 25);
		}),
	);
	return (
		<group position={position} rotation={rotDe(rotation, rotationY)} scale={escala}>
			<R p={[0, 0.07, 0]} s={[0.09, 0.14, 0.06]} r={0.006} c={c} />
			<Lamina p={[0, 0.07, 0.0305]} s={[0.084, 0.132]} m={etiqueta} />
			<Lamina p={[0, 0.07, -0.0305]} s={[0.084, 0.132]} m={etiqueta} rot={[0, Math.PI, 0]} />
			{popote ? (
				<group>
					<Palo a={[0.02, 0.135, 0.01]} b={[0.026, 0.2, 0.01]} r={0.004} c="#ffffff" sombra={false} />
					<Palo a={[0.026, 0.2, 0.01]} b={[0.045, 0.215, 0.01]} r={0.004} c="#ffffff" sombra={false} />
				</group>
			) : null}
		</group>
	);
};

/** Bolsa de pan de caja (acostada a lo largo de X) con amarre rojo. ≈ 0.48 × 0.16 × 0.17. */
export const BolsaPan: React.FC<PropProps> = ({position = [0, 0, 0], rotation, rotationY, escala = 1}) => {
	const bolsa = useMemo(() => new THREE.MeshStandardMaterial({color: '#ffffff', roughness: 0.15, transparent: true, opacity: 0.42, depthWrite: false}), []);
	const banda = matMapa('panBanda', () =>
		lienzo(256, 64, (ctx) => {
			ctx.fillStyle = '#1e5bb8';
			ctx.fillRect(0, 0, 256, 64);
			ctx.fillStyle = '#ffd23f';
			ctx.fillRect(0, 50, 256, 8);
			ctx.fillStyle = '#ffffff';
			ctx.font = `38px ${FUENTE}`;
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.fillText('PAN', 128, 28);
		}),
	);
	return (
		<group position={position} rotation={rotDe(rotation, rotationY)} scale={escala}>
			<R p={[0, 0.072, 0]} s={[0.36, 0.13, 0.145]} r={0.05} c="#e9b46f" />
			<R p={[0, 0.085, 0]} s={[0.365, 0.11, 0.12]} r={0.04} c="#fff3dc" sombra={false} />
			<mesh geometry={G.redonda(0.42, 0.16, 0.17, 0.06)} material={bolsa} position={[0.02, 0.08, 0]} castShadow />
			<B p={[0.0, 0.08, 0.0]} s={[0.16, 0.162, 0.172]} c="#1e5bb8" sombra={false} />
			<Lamina p={[0, 0.08, 0.0865]} s={[0.16, 0.06]} m={banda} />
			<Lamina p={[0, 0.1615, 0]} s={[0.16, 0.06]} m={banda} rot={[-Math.PI / 2, 0, 0]} />
			<Cil p={[0.25, 0.08, 0]} r={0.045} h={0.07} arriba={0.3} m={bolsa} rot={[0, 0, -Math.PI / 2]} sombra={false} />
			<Cil p={[0.25, 0.08, 0]} r={0.018} h={0.012} c="#e53935" rot={[0, 0, -Math.PI / 2]} sombra={false} />
		</group>
	);
};
