// Borrador "El vecino del 4B": reparto de personajes de bloque (juguete con cabeza de cubo).
// Todo se dibuja en código (geometría + caras en canvas); no usa assets externos ni marcas.
// Base en y=0 mirando a +Z. Determinista: solo depende de useCurrentFrame() y de las props.
import React, {useEffect, useMemo} from 'react';
import {useCurrentFrame} from 'remotion';
import * as THREE from 'three';

export type Cara =
	| 'normal'
	| 'feliz'
	| 'sorpresa'
	| 'miedo'
	| 'enojado'
	| 'sospecha'
	| 'triste'
	| 'presumido'
	| 'grito'
	| 'sonrisaFija';
export type Rol = 'PROTA' | 'VECINO' | 'NINO1' | 'NINO2' | 'NINO3';
export type Brazos =
	| 'abajo'
	| 'arriba'
	| 'senala'
	| 'jarra'
	| 'binoculares'
	| 'libreta'
	| 'regadera'
	| 'cabeza'
	| 'stop'
	| 'ruego';

export type BloqueProps = {
	rol: Rol;
	position?: [number, number, number];
	rotationY?: number;
	escala?: number;
	cara?: Cara;
	/** La boca se mueve sola (según el frame) como si hablara. */
	habla?: boolean;
	caminando?: boolean;
	corriendo?: boolean;
	brazos?: Brazos;
	/** -1 (su derecha, -X) … 1 (su izquierda, +X): gira un poco la cabeza y mueve los ojos. */
	mirar?: number;
	/** Desfase en frames para que dos personajes no caminen/parpadeen igual. */
	fase?: number;
	/** Por defecto true; el VECINO por defecto false ("nunca parpadea"). */
	parpadea?: boolean;
	/** 0..1 abre el abrigo: VECINO → 3 niños apilados; PROTA → 2 gatos apilados. */
	abrigoAbierto?: number;
};

type V3 = [number, number, number];

// ---------------------------------------------------------------- medidas
// Adulto (PROTA): piernas 0.62 + torso 0.58 + cuello 0.02 + cabeza 0.52 = 1.74
const AD = {pierna: {w: 0.22, h: 0.62, d: 0.24}, torso: {w: 0.56, h: 0.58, d: 0.32}, brazo: {w: 0.2, d: 0.22, sup: 0.3, inf: 0.24, mano: 0.1}, cabeza: 0.52};
// Niño: piernas 0.33 + torso 0.38 + cuello 0.02 + cabeza 0.42 = 1.15
const NI = {pierna: {w: 0.15, h: 0.33, d: 0.17}, torso: {w: 0.42, h: 0.38, d: 0.24}, brazo: {w: 0.14, d: 0.15, sup: 0.18, inf: 0.17, mano: 0}, cabeza: 0.42};
type Medidas = typeof AD;

// Pila de niños dentro del abrigo del VECINO (escala K): NINO3 abajo, NINO2 en sus hombros, NINO1 arriba.
const K = 0.8;
const HOMBRO_NINO = NI.pierna.h + NI.torso.h; // 0.71
const PILA = {n3: 0, n2: HOMBRO_NINO * K - 0.03, n1: 2 * (HOMBRO_NINO * K - 0.03)};
const HOMBRO_VECINO = PILA.n1 + HOMBRO_NINO * K; // ≈1.65
const CARA_VECINO = HOMBRO_VECINO + 0.02 * K + (NI.cabeza * K) / 2;

/** y del centro de la cara (de pie, escala 1). */
export const ALTURA_CARA: Record<Rol, number> = {
	PROTA: AD.pierna.h + AD.torso.h + 0.02 + AD.cabeza / 2, // 1.48
	VECINO: Math.round(CARA_VECINO * 1000) / 1000, // ≈1.84 (sombrero hasta ≈2.15)
	NINO1: NI.pierna.h + NI.torso.h + 0.02 + NI.cabeza / 2, // 0.94
	NINO2: NI.pierna.h + NI.torso.h + 0.02 + NI.cabeza / 2,
	NINO3: NI.pierna.h + NI.torso.h + 0.02 + NI.cabeza / 2,
};

// ---------------------------------------------------------------- paleta
type Estilo = {
	piel: string;
	pelo: string;
	peinado: 'prota' | 'puntas' | 'hongo' | 'rizos' | 'ninguno';
	camisa: string;
	detalle: string;
	pantalon: string;
	zapato: string;
	suela: string;
	pecas?: boolean;
};
const ESTILO: Record<Rol, Estilo> = {
	PROTA: {piel: '#f2c49b', pelo: '#2c2427', peinado: 'prota', camisa: '#9aa0a8', detalle: '#7d838c', pantalon: '#3c4250', zapato: '#2a2526', suela: '#e9e4dc'},
	NINO1: {piel: '#f5cfa6', pelo: '#e0702a', peinado: 'puntas', camisa: '#e5443b', detalle: '#ffffff', pantalon: '#3d63b8', zapato: '#ffffff', suela: '#e5443b'},
	NINO2: {piel: '#e9b98c', pelo: '#6a4024', peinado: 'hongo', camisa: '#1fb3a6', detalle: '#ffd23f', pantalon: '#c9a46c', zapato: '#2f6fe0', suela: '#ffffff', pecas: true},
	NINO3: {piel: '#a8704a', pelo: '#2a1a14', peinado: 'rizos', camisa: '#8b4fd1', detalle: '#ffd23f', pantalon: '#474b57', zapato: '#ffd23f', suela: '#ffffff'},
	VECINO: {piel: '#f5cfa6', pelo: '#e0702a', peinado: 'ninguno', camisa: '#e5443b', detalle: '#ffffff', pantalon: '#3d63b8', zapato: '#ffffff', suela: '#e5443b'},
};
const MOSTAZA = '#e2a72e';
const MOSTAZA_OSC = '#c98d1c';
const FORRO_PROTA = '#8c5a22';
const GABARDINA = '#7d5435';
const GABARDINA_OSC = '#5e3d25';
const FORRO_VECINO = '#5b2626';

// ---------------------------------------------------------------- utilidades
const hash = (n: number) => {
	const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
	return x - Math.floor(x);
};
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const suave = (v: number) => {
	const t = clamp01(v);
	return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------- geometría (memo por módulo)
const cacheGeo = new Map<string, THREE.BufferGeometry>();
const geo = <T extends THREE.BufferGeometry>(clave: string, crear: () => T): T => {
	let g = cacheGeo.get(clave);
	if (!g) {
		g = crear();
		cacheGeo.set(clave, g);
	}
	return g as T;
};

/** Caja con aristas redondeadas; UV recalculadas por cara (la cara +Z queda 0..1 sin deformar). */
function cajaRedonda(w: number, h: number, d: number, radio: number, k = 2) {
	const r = Math.max(0.0001, Math.min(radio, w / 2, h / 2, d / 2) * 0.999);
	const N = 2 * k + 1;
	const g = new THREE.BoxGeometry(1, 1, 1, N, N, N);
	const pos = g.attributes.position;
	const nor = g.attributes.normal;
	const uv = g.attributes.uv;
	const mitad = [w / 2, h / 2, d / 2];
	const remap = (t: number, m: number) => {
		const j = Math.round((t + 0.5) * N);
		if (j <= k) return -m + r * (j / k);
		return m - r + r * ((j - k - 1) / k);
	};
	const v = new THREE.Vector3();
	const n = new THREE.Vector3();
	const porCara = (N + 1) * (N + 1);
	for (let i = 0; i < pos.count; i++) {
		const p = [remap(pos.getX(i), mitad[0]), remap(pos.getY(i), mitad[1]), remap(pos.getZ(i), mitad[2])];
		const dentro = p.map((c, a) => Math.max(-(mitad[a] - r), Math.min(mitad[a] - r, c)));
		n.set(p[0] - dentro[0], p[1] - dentro[1], p[2] - dentro[2]);
		if (n.lengthSq() > 1e-12) {
			n.normalize();
			v.set(dentro[0], dentro[1], dentro[2]).addScaledVector(n, r);
		} else {
			v.set(p[0], p[1], p[2]);
			n.set(nor.getX(i), nor.getY(i), nor.getZ(i));
		}
		pos.setXYZ(i, v.x, v.y, v.z);
		nor.setXYZ(i, n.x, n.y, n.z);
		const cara = Math.floor(i / porCara);
		const U = (x: number, m: number) => clamp01((x + m) / (2 * m));
		let uu = 0;
		let vv = 0;
		if (cara === 0) [uu, vv] = [1 - U(v.z, mitad[2]), U(v.y, mitad[1])];
		else if (cara === 1) [uu, vv] = [U(v.z, mitad[2]), U(v.y, mitad[1])];
		else if (cara === 2) [uu, vv] = [U(v.x, mitad[0]), 1 - U(v.z, mitad[2])];
		else if (cara === 3) [uu, vv] = [U(v.x, mitad[0]), U(v.z, mitad[2])];
		else if (cara === 4) [uu, vv] = [U(v.x, mitad[0]), U(v.y, mitad[1])];
		else [uu, vv] = [1 - U(v.x, mitad[0]), U(v.y, mitad[1])];
		uv.setXY(i, uu, vv);
	}
	pos.needsUpdate = true;
	nor.needsUpdate = true;
	uv.needsUpdate = true;
	return g;
}

const caja = (w: number, h: number, d: number, r = 0.035) => geo(`c${w.toFixed(4)}|${h.toFixed(4)}|${d.toFixed(4)}|${r.toFixed(4)}`, () => cajaRedonda(w, h, d, r));
const piramide = (r: number, h: number) => geo(`p${r}|${h}`, () => new THREE.CylinderGeometry(0, r, h, 4, 1));
const cilindro = (rArr: number, rAb: number, h: number, seg = 20) => geo(`y${rArr}|${rAb}|${h}|${seg}`, () => new THREE.CylinderGeometry(rArr, rAb, h, seg));
const esfera = (r: number) => geo(`e${r}`, () => new THREE.SphereGeometry(r, 14, 10));
const toro = (r: number, t: number) => geo(`t${r}|${t}`, () => new THREE.TorusGeometry(r, t, 8, 20, Math.PI));

// ---------------------------------------------------------------- materiales (memo por módulo)
const cacheMat = new Map<string, THREE.MeshStandardMaterial>();
const mat = (color: string, rugosidad = 0.62, metal = 0) => {
	const clave = `${color}|${rugosidad}|${metal}`;
	let m = cacheMat.get(clave);
	if (!m) {
		m = new THREE.MeshStandardMaterial({color, roughness: rugosidad, metalness: metal});
		cacheMat.set(clave, m);
	}
	return m;
};

// ---------------------------------------------------------------- texturas de cara (cache por clave + refcount)
type Entrada = {tex: THREE.CanvasTexture; mat: THREE.MeshStandardMaterial; refs: number; uso: number};
const cacheCaras = new Map<string, Entrada>();
let relojCaras = 0;
const MAX_INACTIVAS = 64;
const TAM_CARA = 512;

function podarCaras() {
	const inactivas = [...cacheCaras.entries()].filter(([, e]) => e.refs <= 0).sort((a, b) => a[1].uso - b[1].uso);
	for (let i = 0; i < inactivas.length - MAX_INACTIVAS; i++) {
		const [clave, e] = inactivas[i];
		e.tex.dispose();
		e.mat.dispose();
		cacheCaras.delete(clave);
	}
}
function tomarCara(clave: string, dibujar: (ctx: CanvasRenderingContext2D, S: number) => void): Entrada {
	let e = cacheCaras.get(clave);
	if (!e) {
		const c = document.createElement('canvas');
		c.width = TAM_CARA;
		c.height = TAM_CARA;
		const ctx = c.getContext('2d')!;
		dibujar(ctx, TAM_CARA);
		const tex = new THREE.CanvasTexture(c);
		tex.colorSpace = THREE.SRGBColorSpace;
		tex.anisotropy = 4;
		tex.generateMipmaps = true;
		const m = new THREE.MeshStandardMaterial({map: tex, roughness: 0.6});
		e = {tex, mat: m, refs: 0, uso: 0};
		cacheCaras.set(clave, e);
	}
	e.refs++;
	e.uso = ++relojCaras;
	return e;
}
function soltarCara(clave: string) {
	const e = cacheCaras.get(clave);
	if (e) e.refs--;
	podarCaras();
}
const useMatCara = (clave: string, dibujar: (ctx: CanvasRenderingContext2D, S: number) => void) => {
	// eslint-disable-next-line react-hooks/exhaustive-deps
	const e = useMemo(() => tomarCara(clave, dibujar), [clave]);
	useEffect(() => () => soltarCara(clave), [clave]);
	return e.mat;
};

// ---------------------------------------------------------------- dibujo de caras humanas
type Ojo = 'oval' | 'blanco' | 'fijo' | 'parpado';
type Boca = 'sonrisa' | 'grande' | 'O' | 'ondulada' | 'dientes' | 'lado' | 'triste' | 'smirk' | 'grito' | 'fija';
type Expr = {
	ojo: Ojo;
	esc: number;
	/** párpado: fracción tapada arriba y ángulo (+ = el lado interior más bajo) */
	parpado?: number;
	angParpado?: number;
	/** cejas: [izq interior, izq exterior, der interior, der exterior] (sube +); izq = lado izquierdo del lienzo */
	cejas: [number, number, number, number];
	boca: Boca;
	sudor?: boolean;
	lagrima?: boolean;
	rubor?: boolean;
};
const EXPR: Record<Cara, Expr> = {
	normal: {ojo: 'oval', esc: 1, cejas: [0.005, 0.0, 0.005, 0.0], boca: 'sonrisa'},
	feliz: {ojo: 'oval', esc: 1.05, cejas: [0.035, 0.02, 0.035, 0.02], boca: 'grande', rubor: true},
	sorpresa: {ojo: 'oval', esc: 1.3, cejas: [0.085, 0.07, 0.085, 0.07], boca: 'O'},
	miedo: {ojo: 'blanco', esc: 1.12, cejas: [0.075, -0.015, 0.075, -0.015], boca: 'ondulada', sudor: true},
	enojado: {ojo: 'parpado', esc: 1, parpado: 0.36, angParpado: 0.35, cejas: [-0.06, 0.03, -0.06, 0.03], boca: 'dientes'},
	sospecha: {ojo: 'parpado', esc: 1, parpado: 0.5, angParpado: 0, cejas: [-0.035, -0.04, 0.03, 0.06], boca: 'lado'},
	triste: {ojo: 'oval', esc: 1.05, cejas: [0.06, -0.035, 0.06, -0.035], boca: 'triste', lagrima: true},
	presumido: {ojo: 'parpado', esc: 1, parpado: 0.45, angParpado: -0.12, cejas: [0.0, 0.0, 0.04, 0.07], boca: 'smirk'},
	grito: {ojo: 'blanco', esc: 1.3, cejas: [0.1, 0.03, 0.1, 0.03], boca: 'grito', sudor: true},
	sonrisaFija: {ojo: 'fijo', esc: 1.25, cejas: [0.08, 0.075, 0.08, 0.075], boca: 'fija'},
};

const TINTA = '#2b1c17';
const BOCA_INT = '#5b1a1c';
const LENGUA = '#e3646e';

type OpcCara = {piel: string; cara: Cara; abre: number; boca: number; mirar: number; bigote?: boolean; pecas?: boolean};

function dibujarCaraHumana(ctx: CanvasRenderingContext2D, S: number, o: OpcCara) {
	const X = (v: number) => v * S;
	ctx.fillStyle = o.piel;
	ctx.fillRect(0, 0, S, S);
	ctx.lineCap = 'round';
	ctx.lineJoin = 'round';
	const e = EXPR[o.cara];
	const mx = o.mirar * 0.03;

	if (e.rubor || o.pecas) {
		for (const s of [-1, 1]) {
			if (e.rubor) {
				ctx.fillStyle = 'rgba(255,110,110,0.32)';
				ctx.beginPath();
				ctx.ellipse(X(0.5 + s * 0.27), X(0.62), X(0.06), X(0.035), 0, 0, Math.PI * 2);
				ctx.fill();
			}
			if (o.pecas) {
				ctx.fillStyle = 'rgba(150,80,40,0.55)';
				for (const [dx, dy] of [[0, 0], [0.035, 0.02], [-0.03, 0.025], [0.01, 0.045]]) {
					ctx.beginPath();
					ctx.arc(X(0.5 + s * (0.27 + dx)), X(0.6 + dy), X(0.009), 0, Math.PI * 2);
					ctx.fill();
				}
			}
		}
	}

	// ---- ojos
	const EY = 0.52;
	for (const s of [-1, 1]) {
		const cx = 0.5 + s * 0.165 + mx;
		const cy = EY;
		const esc = e.esc;
		if (e.ojo === 'blanco' || e.ojo === 'fijo') {
			const rx = (e.ojo === 'fijo' ? 0.078 : 0.07) * esc;
			const ry = (e.ojo === 'fijo' ? 0.09 : 0.084) * esc * Math.max(0.08, o.abre);
			ctx.fillStyle = '#ffffff';
			ctx.strokeStyle = TINTA;
			ctx.lineWidth = X(0.014);
			ctx.beginPath();
			ctx.ellipse(X(cx), X(cy), X(rx), X(ry), 0, 0, Math.PI * 2);
			ctx.fill();
			ctx.stroke();
			if (o.abre > 0.3) {
				const pr = e.ojo === 'fijo' ? 0.021 : 0.032;
				const px = cx + mx * 0.8;
				ctx.fillStyle = TINTA;
				ctx.beginPath();
				ctx.ellipse(X(px), X(cy + 0.004), X(pr), X(pr * 1.15), 0, 0, Math.PI * 2);
				ctx.fill();
				ctx.fillStyle = '#ffffff';
				ctx.beginPath();
				ctx.arc(X(px + pr * 0.4), X(cy - pr * 0.45), X(pr * 0.35), 0, Math.PI * 2);
				ctx.fill();
			}
			continue;
		}
		const rx = 0.06 * esc;
		const ry = 0.09 * esc;
		if (o.abre < 0.25) {
			ctx.strokeStyle = TINTA;
			ctx.lineWidth = X(0.022);
			ctx.beginPath();
			ctx.moveTo(X(cx - rx), X(cy + 0.01));
			ctx.quadraticCurveTo(X(cx), X(cy + 0.035), X(cx + rx), X(cy + 0.01));
			ctx.stroke();
			continue;
		}
		const ryA = ry * o.abre;
		const conParpado = e.ojo === 'parpado' && !!e.parpado;
		const corte = cy - ryA + 2 * ryA * (e.parpado ?? 0);
		const inc = (e.angParpado ?? 0) * 0.07 * -s; // ang > 0: lado interior (hacia 0.5) más bajo
		ctx.save();
		if (conParpado) {
			// solo se dibuja lo que queda debajo del párpado (sin halo)
			ctx.beginPath();
			ctx.moveTo(X(cx - rx - 0.03), X(corte - inc * 1.3));
			ctx.lineTo(X(cx + rx + 0.03), X(corte + inc * 1.3));
			ctx.lineTo(X(cx + rx + 0.03), X(cy + ryA + 0.05));
			ctx.lineTo(X(cx - rx - 0.03), X(cy + ryA + 0.05));
			ctx.closePath();
			ctx.clip();
		}
		ctx.beginPath();
		ctx.ellipse(X(cx), X(cy), X(rx), X(ryA), 0, 0, Math.PI * 2);
		ctx.fillStyle = TINTA;
		ctx.fill();
		ctx.clip();
		ctx.fillStyle = 'rgba(120,80,60,0.45)';
		ctx.beginPath();
		ctx.ellipse(X(cx - 0.008), X(cy + ryA * 0.55), X(rx * 0.6), X(ryA * 0.35), 0, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();
		if (conParpado) {
			ctx.strokeStyle = TINTA;
			ctx.lineWidth = X(0.02);
			ctx.beginPath();
			ctx.moveTo(X(cx - rx - 0.012), X(corte - inc * 1.3));
			ctx.lineTo(X(cx + rx + 0.012), X(corte + inc * 1.3));
			ctx.stroke();
		}
		// highlight
		const hy = conParpado ? Math.max(corte + 0.028, cy - ryA * 0.2) : cy - ryA * 0.42;
		ctx.fillStyle = '#ffffff';
		ctx.beginPath();
		ctx.arc(X(cx + rx * 0.32 + mx * 0.3), X(hy), X(0.021 * esc), 0, Math.PI * 2);
		ctx.fill();
		ctx.beginPath();
		ctx.arc(X(cx - rx * 0.3), X(cy + ryA * 0.45), X(0.008 * esc), 0, Math.PI * 2);
		ctx.fill();
	}

	// ---- cejas (gruesas, redondeadas)
	const BY = 0.375 - (e.esc - 1) * 0.07;
	ctx.strokeStyle = TINTA;
	ctx.lineWidth = X(0.044);
	for (const s of [-1, 1]) {
		const [ini, ext] = s < 0 ? [e.cejas[0], e.cejas[1]] : [e.cejas[2], e.cejas[3]];
		const xi = 0.5 + s * 0.08 + mx * 0.5;
		const xe = 0.5 + s * 0.245 + mx * 0.5;
		const yi = BY - ini;
		const ye = BY - ext + 0.008;
		ctx.beginPath();
		ctx.moveTo(X(xi), X(yi));
		ctx.quadraticCurveTo(X((xi + xe) / 2), X(Math.min(yi, ye) - 0.018), X(xe), X(ye));
		ctx.stroke();
	}

	// ---- boca
	const MY = 0.755;
	const habla = o.boca;
	const abierta = (w: number, h: number, curva: number, dy = 0) => {
		// curva > 0: sonriente (borde de abajo más redondo); < 0: triste
		const y0 = MY + dy - h * 0.35;
		ctx.save();
		ctx.beginPath();
		ctx.moveTo(X(0.5 - w / 2), X(y0 - curva * 0.02));
		ctx.quadraticCurveTo(X(0.5), X(y0 + curva * 0.012), X(0.5 + w / 2), X(y0 - curva * 0.02));
		ctx.bezierCurveTo(X(0.5 + w / 2), X(y0 + h * 0.9), X(0.5 + w * 0.25), X(y0 + h * 1.1), X(0.5), X(y0 + h * 1.1));
		ctx.bezierCurveTo(X(0.5 - w * 0.25), X(y0 + h * 1.1), X(0.5 - w / 2), X(y0 + h * 0.9), X(0.5 - w / 2), X(y0 - curva * 0.02));
		ctx.closePath();
		ctx.fillStyle = BOCA_INT;
		ctx.fill();
		ctx.clip();
		ctx.fillStyle = LENGUA;
		ctx.beginPath();
		ctx.ellipse(X(0.5), X(y0 + h * 1.15), X(w * 0.3), X(h * 0.45), 0, 0, Math.PI * 2);
		ctx.fill();
		if (h > 0.04) {
			ctx.fillStyle = '#ffffff';
			ctx.fillRect(X(0.5 - w / 2), X(y0 - 0.05), X(w), X(0.05 + h * 0.18));
		}
		ctx.restore();
		ctx.strokeStyle = TINTA;
		ctx.lineWidth = X(0.014);
		ctx.stroke();
	};
	const linea = (pts: number[], ancho = 0.022) => {
		ctx.strokeStyle = TINTA;
		ctx.lineWidth = X(ancho);
		ctx.beginPath();
		ctx.moveTo(X(pts[0]), X(pts[1]));
		if (pts.length === 6) ctx.quadraticCurveTo(X(pts[2]), X(pts[3]), X(pts[4]), X(pts[5]));
		else ctx.lineTo(X(pts[2]), X(pts[3]));
		ctx.stroke();
	};
	const hAbre = 0.03 + 0.06 * habla;
	switch (e.boca) {
		case 'sonrisa':
			if (habla > 0) abierta(0.13, hAbre, 0.6);
			else linea([0.42, MY - 0.015, 0.5, MY + 0.045, 0.58, MY - 0.015], 0.024);
			break;
		case 'grande':
			abierta(0.22, 0.09 + 0.03 * habla, 1);
			break;
		case 'O': {
			const k = 0.75 + 0.25 * habla;
			ctx.fillStyle = BOCA_INT;
			ctx.beginPath();
			ctx.ellipse(X(0.5), X(MY + 0.01), X(0.042), X(0.058 * k), 0, 0, Math.PI * 2);
			ctx.fill();
			ctx.strokeStyle = TINTA;
			ctx.lineWidth = X(0.014);
			ctx.stroke();
			ctx.fillStyle = LENGUA;
			ctx.beginPath();
			ctx.ellipse(X(0.5), X(MY + 0.01 + 0.035 * k), X(0.025), X(0.015), 0, 0, Math.PI * 2);
			ctx.fill();
			break;
		}
		case 'ondulada':
			if (habla > 0) abierta(0.13, hAbre, -0.3);
			else {
				ctx.strokeStyle = TINTA;
				ctx.lineWidth = X(0.018);
				ctx.beginPath();
				for (let i = 0; i <= 24; i++) {
					const t = i / 24;
					const x = 0.42 + 0.16 * t;
					const y = MY + 0.012 * Math.sin(t * Math.PI * 4);
					if (i === 0) ctx.moveTo(X(x), X(y));
					else ctx.lineTo(X(x), X(y));
				}
				ctx.stroke();
			}
			break;
		case 'dientes': {
			const h = 0.05 + 0.03 * habla;
			ctx.fillStyle = '#ffffff';
			ctx.strokeStyle = TINTA;
			ctx.lineWidth = X(0.014);
			ctx.beginPath();
			ctx.roundRect(X(0.42), X(MY - h / 2 + 0.01), X(0.16), X(h), X(0.02));
			ctx.fill();
			ctx.stroke();
			ctx.lineWidth = X(0.008);
			ctx.beginPath();
			ctx.moveTo(X(0.42), X(MY + 0.01));
			ctx.lineTo(X(0.58), X(MY + 0.01));
			for (const x of [0.46, 0.5, 0.54]) {
				ctx.moveTo(X(x), X(MY - h / 2 + 0.01));
				ctx.lineTo(X(x), X(MY + h / 2 + 0.01));
			}
			ctx.stroke();
			break;
		}
		case 'lado':
			if (habla > 0) abierta(0.1, hAbre * 0.8, 0, 0);
			else linea([0.445, MY + 0.005, 0.585, MY - 0.018], 0.024);
			break;
		case 'triste':
			if (habla > 0) abierta(0.11, hAbre, -0.8);
			else linea([0.42, MY + 0.03, 0.5, MY - 0.035, 0.58, MY + 0.03], 0.024);
			break;
		case 'smirk':
			if (habla > 0) abierta(0.11, hAbre * 0.8, 0.4);
			else linea([0.43, MY + 0.005, 0.53, MY + 0.025, 0.6, MY - 0.04], 0.024);
			break;
		case 'grito': {
			const k = 0.8 + 0.2 * habla;
			ctx.save();
			ctx.beginPath();
			ctx.ellipse(X(0.5), X(MY + 0.025), X(0.085), X(0.1 * k), 0, 0, Math.PI * 2);
			ctx.fillStyle = BOCA_INT;
			ctx.fill();
			ctx.clip();
			ctx.fillStyle = LENGUA;
			ctx.beginPath();
			ctx.ellipse(X(0.5), X(MY + 0.025 + 0.085 * k), X(0.055), X(0.04), 0, 0, Math.PI * 2);
			ctx.fill();
			ctx.fillStyle = '#ffffff';
			ctx.fillRect(X(0.4), X(MY + 0.025 - 0.1 * k), X(0.2), X(0.028));
			ctx.restore();
			ctx.strokeStyle = TINTA;
			ctx.lineWidth = X(0.014);
			ctx.beginPath();
			ctx.ellipse(X(0.5), X(MY + 0.025), X(0.085), X(0.1 * k), 0, 0, Math.PI * 2);
			ctx.stroke();
			break;
		}
		case 'fija': {
			// sonrisa enorme, de oreja a oreja, con todos los dientes
			const gap = 0.035 * habla;
			const y0 = MY - 0.03;
			const L0 = 0.3;
			const L1 = 0.7;
			const contorno = new Path2D();
			contorno.moveTo(X(L0), X(y0 - 0.025));
			contorno.quadraticCurveTo(X(0.5), X(y0 + 0.02), X(L1), X(y0 - 0.025));
			contorno.quadraticCurveTo(X(0.65), X(y0 + 0.14 + gap), X(0.5), X(y0 + 0.145 + gap));
			contorno.quadraticCurveTo(X(0.35), X(y0 + 0.14 + gap), X(L0), X(y0 - 0.025));
			contorno.closePath();
			ctx.fillStyle = gap > 0 ? BOCA_INT : '#c9b9b0';
			ctx.fill(contorno);
			ctx.save();
			ctx.clip(contorno);
			// dientes: dos filas de bloques blancos redondeados
			const medio = y0 + 0.058;
			ctx.fillStyle = '#ffffff';
			const ancho = 0.05;
			for (let x = L0 - 0.01; x < L1; x += ancho) {
				ctx.beginPath();
				ctx.roundRect(X(x + 0.003), X(y0 - 0.06), X(ancho - 0.006), X(medio - (y0 - 0.06) - 0.004), X(0.01));
				ctx.fill();
				ctx.beginPath();
				ctx.roundRect(X(x + ancho / 2 + 0.003), X(medio + gap + 0.004), X(ancho - 0.006), X(0.12), X(0.01));
				ctx.fill();
			}
			ctx.restore();
			ctx.strokeStyle = TINTA;
			ctx.lineWidth = X(0.016);
			ctx.stroke(contorno);
			// hoyuelos tensos
			linea([0.285, y0 - 0.055, 0.29, y0 - 0.02, 0.315, y0 - 0.012], 0.013);
			linea([0.715, y0 - 0.055, 0.71, y0 - 0.02, 0.685, y0 - 0.012], 0.013);
			break;
		}
	}

	// ---- bigote fino y rizado
	if (o.bigote) {
		const by = e.boca === 'fija' ? MY - 0.1 : MY - 0.065;
		ctx.fillStyle = '#3a2216';
		for (const s of [-1, 1]) {
			ctx.beginPath();
			ctx.moveTo(X(0.5), X(by - 0.02));
			ctx.quadraticCurveTo(X(0.5 + s * 0.07), X(by - 0.05), X(0.5 + s * 0.135), X(by - 0.012));
			ctx.quadraticCurveTo(X(0.5 + s * 0.17), X(by - 0.025), X(0.5 + s * 0.165), X(by - 0.06));
			ctx.quadraticCurveTo(X(0.5 + s * 0.2), X(by - 0.01), X(0.5 + s * 0.14), X(by + 0.022));
			ctx.quadraticCurveTo(X(0.5 + s * 0.07), X(by + 0.03), X(0.5), X(by + 0.018));
			ctx.closePath();
			ctx.fill();
		}
	}

	// ---- gota de sudor
	if (e.sudor) {
		const gx = 0.83;
		const gy = 0.33;
		ctx.beginPath();
		ctx.moveTo(X(gx), X(gy - 0.07));
		ctx.bezierCurveTo(X(gx + 0.02), X(gy - 0.03), X(gx + 0.045), X(gy), X(gx + 0.045), X(gy + 0.025));
		ctx.arc(X(gx), X(gy + 0.025), X(0.045), 0, Math.PI);
		ctx.bezierCurveTo(X(gx - 0.045), X(gy), X(gx - 0.02), X(gy - 0.03), X(gx), X(gy - 0.07));
		ctx.closePath();
		ctx.fillStyle = '#8fd6ff';
		ctx.fill();
		ctx.strokeStyle = '#2f86c4';
		ctx.lineWidth = X(0.01);
		ctx.stroke();
		ctx.fillStyle = '#ffffff';
		ctx.beginPath();
		ctx.ellipse(X(gx - 0.015), X(gy + 0.02), X(0.01), X(0.018), 0, 0, Math.PI * 2);
		ctx.fill();
	}
	if (e.lagrima) {
		const gx = 0.5 - 0.165 + mx;
		const gy = 0.64;
		ctx.fillStyle = '#8fd6ff';
		ctx.strokeStyle = '#2f86c4';
		ctx.lineWidth = X(0.008);
		ctx.beginPath();
		ctx.moveTo(X(gx), X(gy - 0.035));
		ctx.quadraticCurveTo(X(gx + 0.025), X(gy + 0.005), X(gx), X(gy + 0.025));
		ctx.quadraticCurveTo(X(gx - 0.025), X(gy + 0.005), X(gx), X(gy - 0.035));
		ctx.fill();
		ctx.stroke();
	}
}

// ---------------------------------------------------------------- caras de gato
type ModoGato = 'apurado' | 'ups';
type PielGato = {base: string; raya: string; hocico: string};
const GATO_NARANJA: PielGato = {base: '#ef8f3a', raya: '#c4601d', hocico: '#fff1dc'};
const GATO_GRIS: PielGato = {base: '#7f8792', raya: '#5c636d', hocico: '#ffffff'};

function dibujarCaraGato(ctx: CanvasRenderingContext2D, S: number, p: PielGato, modo: ModoGato) {
	const X = (v: number) => v * S;
	ctx.fillStyle = p.base;
	ctx.fillRect(0, 0, S, S);
	ctx.lineCap = 'round';
	ctx.lineJoin = 'round';
	// rayas en la frente
	ctx.fillStyle = p.raya;
	for (const [x, w, h] of [[0.5, 0.07, 0.24], [0.37, 0.05, 0.16], [0.63, 0.05, 0.16]]) {
		ctx.beginPath();
		ctx.moveTo(X(x - w), X(0));
		ctx.lineTo(X(x + w), X(0));
		ctx.lineTo(X(x), X(h));
		ctx.closePath();
		ctx.fill();
	}
	for (const s of [-1, 1]) {
		ctx.beginPath();
		ctx.moveTo(X(0.5 + s * 0.5), X(0.42));
		ctx.lineTo(X(0.5 + s * 0.38), X(0.47));
		ctx.lineTo(X(0.5 + s * 0.5), X(0.52));
		ctx.closePath();
		ctx.fill();
	}
	// hocico claro
	ctx.fillStyle = p.hocico;
	ctx.beginPath();
	ctx.ellipse(X(0.43), X(0.72), X(0.12), X(0.1), 0, 0, Math.PI * 2);
	ctx.ellipse(X(0.57), X(0.72), X(0.12), X(0.1), 0, 0, Math.PI * 2);
	ctx.fill();
	// ojos
	for (const s of [-1, 1]) {
		const cx = 0.5 + s * 0.19;
		const cy = 0.5;
		if (modo === 'apurado') {
			ctx.strokeStyle = TINTA;
			ctx.lineWidth = X(0.03);
			ctx.beginPath();
			ctx.moveTo(X(cx - s * 0.055), X(cy - 0.05));
			ctx.lineTo(X(cx + s * 0.045), X(cy));
			ctx.lineTo(X(cx - s * 0.055), X(cy + 0.05));
			ctx.stroke();
		} else {
			ctx.fillStyle = TINTA;
			ctx.beginPath();
			ctx.ellipse(X(cx), X(cy), X(0.075), X(0.095), 0, 0, Math.PI * 2);
			ctx.fill();
			ctx.fillStyle = '#ffffff';
			ctx.beginPath();
			ctx.arc(X(cx + 0.025), X(cy - 0.035), X(0.03), 0, Math.PI * 2);
			ctx.fill();
			ctx.beginPath();
			ctx.arc(X(cx - 0.025), X(cy + 0.035), X(0.013), 0, Math.PI * 2);
			ctx.fill();
		}
	}
	// nariz
	ctx.fillStyle = '#f07c94';
	ctx.beginPath();
	ctx.moveTo(X(0.46), X(0.645));
	ctx.lineTo(X(0.54), X(0.645));
	ctx.lineTo(X(0.5), X(0.69));
	ctx.closePath();
	ctx.fill();
	// boca
	ctx.strokeStyle = TINTA;
	ctx.lineWidth = X(0.016);
	if (modo === 'apurado') {
		ctx.fillStyle = BOCA_INT;
		ctx.beginPath();
		ctx.ellipse(X(0.5), X(0.77), X(0.05), X(0.05), 0, 0, Math.PI * 2);
		ctx.fill();
		ctx.stroke();
		ctx.fillStyle = '#ffffff';
		for (const s of [-1, 1]) {
			ctx.beginPath();
			ctx.moveTo(X(0.5 + s * 0.035), X(0.73));
			ctx.lineTo(X(0.5 + s * 0.02), X(0.755));
			ctx.lineTo(X(0.5 + s * 0.005), X(0.73));
			ctx.fill();
		}
	} else {
		ctx.beginPath();
		ctx.moveTo(X(0.5), X(0.69));
		ctx.lineTo(X(0.5), X(0.72));
		ctx.moveTo(X(0.43), X(0.72));
		ctx.quadraticCurveTo(X(0.465), X(0.76), X(0.5), X(0.72));
		ctx.quadraticCurveTo(X(0.535), X(0.76), X(0.57), X(0.72));
		ctx.stroke();
	}
	// bigotes
	ctx.lineWidth = X(0.008);
	ctx.strokeStyle = 'rgba(43,28,23,0.8)';
	for (const s of [-1, 1]) {
		for (const dy of [-0.03, 0, 0.03]) {
			ctx.beginPath();
			ctx.moveTo(X(0.5 + s * 0.13), X(0.71 + dy * 0.5));
			ctx.lineTo(X(0.5 + s * 0.3), X(0.7 + dy * 1.4));
			ctx.stroke();
		}
	}
	// cachetes
	ctx.fillStyle = 'rgba(255,120,140,0.35)';
	for (const s of [-1, 1]) {
		ctx.beginPath();
		ctx.ellipse(X(0.5 + s * 0.3), X(0.62), X(0.05), X(0.03), 0, 0, Math.PI * 2);
		ctx.fill();
	}
}

// pelaje atigrado (para cuerpo/patas de gato): una textura por pelaje, se crea una sola vez
const cachePelaje = new Map<string, THREE.MeshStandardMaterial>();
const matPelaje = (p: PielGato) => {
	let m = cachePelaje.get(p.base);
	if (!m) {
		const c = document.createElement('canvas');
		c.width = 128;
		c.height = 128;
		const ctx = c.getContext('2d')!;
		ctx.fillStyle = p.base;
		ctx.fillRect(0, 0, 128, 128);
		ctx.fillStyle = p.raya;
		for (let i = 0; i < 4; i++) {
			const y = 10 + i * 32;
			ctx.beginPath();
			ctx.moveTo(0, y);
			ctx.lineTo(128, y + 6);
			ctx.lineTo(128, y + 16);
			ctx.lineTo(0, y + 12);
			ctx.closePath();
			ctx.fill();
		}
		const tex = new THREE.CanvasTexture(c);
		tex.colorSpace = THREE.SRGBColorSpace;
		m = new THREE.MeshStandardMaterial({map: tex, roughness: 0.75});
		cachePelaje.set(p.base, m);
	}
	return m;
};

// ---------------------------------------------------------------- piezas
const P: React.FC<{g: THREE.BufferGeometry; m: THREE.Material | THREE.Material[]; p?: V3; r?: V3; s?: V3 | number}> = ({g, m, p, r, s}) => (
	<mesh geometry={g} material={m} position={p} rotation={r} scale={s} castShadow receiveShadow />
);

// ---------------------------------------------------------------- cabeza
type CabezaProps = {
	tam: number;
	estilo: Estilo;
	clave: string;
	opc: OpcCara;
	sombrero?: boolean;
	binoculares?: boolean;
	semilla: number;
};
const Cabeza: React.FC<CabezaProps> = ({tam: s, estilo, clave, opc, sombrero, binoculares, semilla}) => {
	const caraMat = useMatCara(clave, (ctx, S) => dibujarCaraHumana(ctx, S, opc));
	const piel = mat(estilo.piel, 0.6);
	const mats = useMemo(() => [piel, piel, piel, piel, caraMat, piel], [piel, caraMat]);
	return (
		<group>
			<P g={caja(s, s, s, s * 0.13)} m={mats} />
			<Peinado tam={s} estilo={estilo} semilla={semilla} />
			{sombrero ? <Sombrero tam={s} /> : null}
			{binoculares ? <Binoculares tam={s} /> : null}
		</group>
	);
};

const Peinado: React.FC<{tam: number; estilo: Estilo; semilla: number}> = ({tam: s, estilo, semilla}) => {
	const m = mat(estilo.pelo, 0.7);
	const piezas = useMemo(() => {
		const out: {g: THREE.BufferGeometry; p: V3; r: V3}[] = [];
		const h = s / 2;
		if (estilo.peinado === 'prota') {
			// melena negra despeinada: casquete + mechones de pico en todas direcciones
			out.push({g: caja(s * 1.06, s * 0.15, s * 1.06, s * 0.06), p: [0, h + s * 0.02, -s * 0.005], r: [0, 0, 0]});
			out.push({g: caja(s * 1.07, s * 0.5, s * 0.16, s * 0.05), p: [0, h - s * 0.2, -h - s * 0.01], r: [0, 0, 0]});
			for (const sx of [-1, 1]) out.push({g: caja(s * 0.1, s * 0.34, s * 0.75, s * 0.04), p: [sx * (h + s * 0.015), h - s * 0.1, -s * 0.12], r: [0, 0, 0]});
			// flequillo: picos que caen sobre la frente
			for (let i = 0; i < 6; i++) {
				const x = -h * 0.85 + (i / 5) * h * 1.7;
				const t = hash(semilla + i * 3.1);
				out.push({g: piramide(s * 0.13, s * (0.3 + t * 0.1)), p: [x, h + s * 0.0, h - s * 0.02], r: [Math.PI * 0.6 + t * 0.2, Math.PI / 4, (t - 0.5) * 0.6]});
			}
			// picos arriba, despeinados
			for (let i = 0; i < 9; i++) {
				const t = hash(semilla + 20 + i * 1.7);
				const u = hash(semilla + 40 + i * 2.3);
				const x = (t - 0.5) * s * 0.9;
				const z = (u - 0.5) * s * 0.85;
				out.push({g: piramide(s * 0.13, s * (0.22 + u * 0.12)), p: [x, h + s * 0.15, z], r: [(u - 0.5) * 1.3 - 0.25, Math.PI / 4 + t, (t - 0.5) * 1.4]});
			}
		} else if (estilo.peinado === 'puntas') {
			// corona de puntas tipo juguete (naranja)
			out.push({g: caja(s * 1.06, s * 0.16, s * 1.06, s * 0.05), p: [0, h + s * 0.02, 0], r: [0, 0, 0]});
			out.push({g: caja(s * 1.06, s * 0.36, s * 0.14, s * 0.05), p: [0, h - s * 0.14, -h], r: [0, 0, 0]});
			for (let i = 0; i < 5; i++) {
				const x = -h * 0.8 + (i / 4) * h * 1.6;
				out.push({g: piramide(s * 0.12, s * 0.22), p: [x, h + s * 0.02, h + s * 0.02], r: [Math.PI * 0.5, Math.PI / 4, 0]});
			}
			for (let i = 0; i < 8; i++) {
				const t = hash(semilla + i * 5.7);
				const ang = (i / 8) * Math.PI * 2;
				out.push({g: piramide(s * 0.14, s * 0.3), p: [Math.cos(ang) * s * 0.28, h + s * 0.2, Math.sin(ang) * s * 0.28], r: [Math.sin(ang) * 0.5, Math.PI / 4 + t * 0.3, -Math.cos(ang) * 0.5]});
			}
			out.push({g: piramide(s * 0.16, s * 0.36), p: [0, h + s * 0.25, 0], r: [-0.1, Math.PI / 4, 0.15]});
		} else if (estilo.peinado === 'hongo') {
			// corte de hongo: casco con flequillo recto
			out.push({g: caja(s * 1.1, s * 0.22, s * 1.1, s * 0.09), p: [0, h + s * 0.04, 0], r: [0, 0, 0]});
			out.push({g: caja(s * 1.1, s * 0.2, s * 0.12, s * 0.05), p: [0, h - s * 0.1, h + s * 0.02], r: [0, 0, 0]});
			for (const sx of [-1, 1]) out.push({g: caja(s * 0.12, s * 0.55, s * 1.1, s * 0.05), p: [sx * (h + s * 0.02), h - s * 0.22, 0], r: [0, 0, 0]});
			out.push({g: caja(s * 1.1, s * 0.62, s * 0.12, s * 0.05), p: [0, h - s * 0.26, -h - s * 0.02], r: [0, 0, 0]});
		} else if (estilo.peinado === 'rizos') {
			// rizos: cubitos redondeados apilados
			const c = caja(s * 0.22, s * 0.22, s * 0.22, s * 0.08);
			for (let i = 0; i < 4; i++)
				for (let j = 0; j < 4; j++) {
					const t = hash(semilla + i * 7 + j * 13);
					out.push({g: c, p: [-h * 0.75 + i * h * 0.5, h + s * (0.05 + t * 0.06), -h * 0.75 + j * h * 0.5], r: [t, t * 2, t * 0.5]});
				}
			for (let i = 0; i < 4; i++) {
				const t = hash(semilla + 80 + i);
				out.push({g: c, p: [-h * 0.75 + i * h * 0.5, h - s * 0.06, h - s * 0.02], r: [t, t, 0]});
				out.push({g: c, p: [-h * 0.75 + i * h * 0.5, h - s * 0.2, -h], r: [t, 0, t]});
			}
			for (const sx of [-1, 1]) for (let j = 0; j < 3; j++) out.push({g: c, p: [sx * h, h - s * 0.08, -h * 0.6 + j * h * 0.45], r: [j, 0, sx]});
		}
		return out;
	}, [s, estilo.peinado, semilla]);
	return (
		<group>
			{piezas.map((q, i) => (
				<P key={i} g={q.g} m={m} p={q.p} r={q.r} />
			))}
		</group>
	);
};

const Sombrero: React.FC<{tam: number}> = ({tam: s}) => {
	const h = s / 2;
	return (
		<group position={[0, h + s * 0.02, -s * 0.02]} rotation={[-0.06, 0, 0.07]}>
			<P g={cilindro(s * 0.95, s * 0.95, s * 0.06, 28)} m={mat('#3a302b', 0.8)} />
			<P g={cilindro(s * 0.6, s * 0.66, s * 0.5, 24)} m={mat('#3a302b', 0.8)} p={[0, s * 0.27, 0]} />
			<P g={cilindro(s * 0.665, s * 0.67, s * 0.12, 24)} m={mat('#1c1716', 0.6)} p={[0, s * 0.09, 0]} />
			<P g={caja(s * 0.9, s * 0.1, s * 0.5, s * 0.04)} m={mat('#332a26', 0.8)} p={[0, s * 0.5, 0]} />
		</group>
	);
};

const Binoculares: React.FC<{tam: number}> = ({tam: s}) => {
	const negro = mat('#1d1f24', 0.4, 0.2);
	const lente = mat('#7fc8ff', 0.15, 0.4);
	return (
		<group position={[0, s * 0.03, s / 2 + s * 0.17]}>
			{[-1, 1].map((sx) => (
				<group key={sx} position={[sx * s * 0.17, 0, 0]} rotation={[Math.PI / 2, 0, 0]}>
					<P g={cilindro(s * 0.115, s * 0.1, s * 0.32, 18)} m={negro} />
					<P g={cilindro(s * 0.085, s * 0.085, s * 0.01, 18)} m={lente} p={[0, s * 0.165, 0]} />
					<P g={cilindro(s * 0.125, s * 0.125, s * 0.07, 18)} m={mat('#3a3d45', 0.5)} p={[0, s * 0.1, 0]} />
				</group>
			))}
			<P g={caja(s * 0.2, s * 0.08, s * 0.12, s * 0.02)} m={negro} />
		</group>
	);
};

// ---------------------------------------------------------------- brazos
type Pose = {sx: number; sy?: number; sz: number; ex?: number; ez?: number; q?: THREE.Quaternion};

/** IK de dos huesos: el hombro apunta para que la mano (centro) llegue a `obj`; el codo dobla hacia delante. */
const ABAJO = new THREE.Vector3(0, -1, 0);
const EJE_X = new THREE.Vector3(1, 0, 0);
function ik(hombro: V3, obj: V3, a: number, b: number): Pose {
	const d = new THREE.Vector3(obj[0] - hombro[0], obj[1] - hombro[1], obj[2] - hombro[2]);
	const D = Math.min(Math.max(d.length(), Math.abs(a - b) + 1e-3), a + b - 1e-3);
	d.normalize();
	const c = (v: number) => Math.max(-1, Math.min(1, v));
	const alfa = Math.acos(c((a * a + D * D - b * b) / (2 * a * D)));
	const gamma = Math.acos(c((a * a + b * b - D * D) / (2 * a * b)));
	const q = new THREE.Quaternion().setFromUnitVectors(ABAJO, d);
	q.multiply(new THREE.Quaternion().setFromAxisAngle(EJE_X, alfa));
	return {sx: 0, sz: 0, q, ex: -(Math.PI - gamma)};
}
type ColBrazo = {sup: string; inf: string; mano: string; puno?: string};

const Brazo: React.FC<{lado: 1 | -1; x: number; y: number; pose: Pose; med: Medidas['brazo']; col: ColBrazo}> = ({lado, x, y, pose, med, col}) => {
	const {w, d, sup, inf, mano} = med;
	return (
		<group position={[lado * x, y, 0]} {...(pose.q ? {quaternion: pose.q} : {rotation: [pose.sx, pose.sy ?? 0, pose.sz] as V3})}>
			<P g={caja(w, sup + w * 0.5, d, w * 0.18)} m={mat(col.sup)} p={[0, -sup / 2 + w * 0.25, 0]} />
			{col.puno ? <P g={caja(w * 1.08, w * 0.7, d * 1.08, w * 0.15)} m={mat(col.puno)} p={[0, -w * 0.1, 0]} /> : null}
			<group position={[0, -sup, 0]} rotation={[pose.ex ?? 0, 0, pose.ez ?? 0]}>
				<P g={caja(w * 0.97, w * 0.9, d * 0.97, w * 0.3)} m={mat(col.sup)} />
				<P g={caja(w * 0.97, inf, d * 0.97, w * 0.18)} m={mat(col.inf)} p={[0, -inf / 2, 0]} />
				{mano > 0 ? <P g={caja(w * 0.88, mano + 0.03, d * 0.88, w * 0.25)} m={mat(col.mano)} p={[0, -inf - mano / 2 + 0.02, 0]} /> : null}
			</group>
		</group>
	);
};

type CtxBrazos = {hx: number; yH: number; yCara: number; s: number; zF: number; a: number; b: number};
type Objetivos = {L?: V3; R?: V3};

/** Dónde van las manos (espacio del cuerpo) en las poses que sostienen algo o tocan algo. */
function objetivosManos(b: Brazos, f: number, c: CtxBrazos): Objetivos {
	const osc = Math.sin(f * 0.9);
	switch (b) {
		case 'binoculares':
			return {L: [c.s * 0.3, c.yCara + c.s * 0.0, c.s * 0.62], R: [-c.s * 0.3, c.yCara + c.s * 0.0, c.s * 0.62]};
		case 'libreta':
			return {L: [c.hx * 0.25, c.yH - c.a * 0.95, c.zF + c.a * 0.75], R: [-c.hx * 0.15 + osc * 0.015, c.yH - c.a * 0.8 + Math.sin(f * 0.45) * 0.01, c.zF + c.a * 0.85]};
		case 'regadera':
			return {R: [-c.hx - 0.02, c.yH - c.a * 0.55, c.zF + c.a * 1.25]};
		case 'ruego': {
			const t = Math.sin(f * 0.5) * 0.012;
			return {L: [c.hx * 0.08, c.yH - c.a * 0.55 + t, c.zF + c.a * 0.75], R: [-c.hx * 0.08, c.yH - c.a * 0.55 + t, c.zF + c.a * 0.75]};
		}
		case 'cabeza':
			return {L: [c.s / 2 + 0.05, c.yCara + c.s * 0.12, 0.02], R: [-c.s / 2 - 0.05, c.yCara + c.s * 0.12, 0.02]};
		case 'stop':
			return {R: [-c.hx * 0.7, c.yH + 0.04, c.zF + 2]};
		case 'senala':
			return {R: [-c.hx * 0.9, c.yH + 0.12, c.zF + 2]};
		default:
			return {};
	}
}

/** Pose de los dos brazos. L = su brazo izquierdo (+X). */
function posesBrazos(b: Brazos, f: number, swing: number, c: CtxBrazos): {L: Pose; R: Pose; obj: Objetivos} {
	const abajoL: Pose = {sx: swing, sz: 0.06, ex: -Math.abs(swing) * 0.4};
	const abajoR: Pose = {sx: -swing, sz: -0.06, ex: -Math.abs(swing) * 0.4};
	const osc = Math.sin(f * 0.25);
	const obj = objetivosManos(b, f, c);
	if (obj.L || obj.R) {
		const L = obj.L ? ik([c.hx, c.yH, 0], obj.L, c.a, c.b) : abajoL;
		const R = obj.R ? ik([-c.hx, c.yH, 0], obj.R, c.a, c.b) : abajoR;
		return {L, R, obj};
	}
	switch (b) {
		case 'arriba':
			return {L: {sx: -0.25, sz: 2.65 + osc * 0.12}, R: {sx: -0.25, sz: -2.65 - osc * 0.12}, obj};
		case 'jarra':
			return {L: {sx: 0.15, sz: 0.85, ez: -1.75}, R: {sx: 0.15, sz: -0.85, ez: 1.75}, obj};
		default:
			return {L: abajoL, R: abajoR, obj};
	}
}

/** Objetos en las manos (libreta + lápiz, regadera). */
const Accesorios: React.FC<{b: Brazos; obj: Objetivos; f: number; esc: number}> = ({b, obj, f, esc}) => {
	if (b === 'libreta' && obj.L && obj.R)
		return (
			<group>
				<group position={[obj.L[0] - 0.02 * esc, obj.L[1] + 0.03 * esc, obj.L[2] + 0.02 * esc]} rotation={[-0.75, -0.35, 0.05]} scale={esc}>
					<P g={caja(0.19, 0.25, 0.025, 0.01)} m={mat('#c9413a')} />
					<P g={caja(0.17, 0.23, 0.01, 0.004)} m={mat('#fbf6e9', 0.9)} p={[0, 0, 0.016]} />
					<P g={caja(0.11, 0.008, 0.004, 0.001)} m={mat('#9aa7c0')} p={[0, 0.05, 0.023]} />
					<P g={caja(0.12, 0.008, 0.004, 0.001)} m={mat('#9aa7c0')} p={[0, 0.02, 0.023]} />
					<P g={caja(0.08, 0.008, 0.004, 0.001)} m={mat('#9aa7c0')} p={[-0.02, -0.01, 0.023]} />
				</group>
				<group position={[obj.R[0], obj.R[1] + 0.02 * esc, obj.R[2] + 0.02 * esc]} rotation={[-0.5, 0, 0.75]} scale={esc}>
					<P g={cilindro(0.013, 0.013, 0.2, 6)} m={mat('#f4c430')} p={[0, 0.03, 0]} />
					<P g={cilindro(0.013, 0, 0.035, 6)} m={mat('#e8d2a8')} p={[0, -0.088, 0]} />
					<P g={cilindro(0.014, 0.014, 0.025, 6)} m={mat('#e88aa0')} p={[0, 0.14, 0]} />
				</group>
			</group>
		);
	if (b === 'regadera' && obj.R) return <Regadera f={f} pos={obj.R} esc={esc} />;
	return null;
};
// ---------------------------------------------------------------- objetos que sostiene (en espacio del torso)
const Regadera: React.FC<{f: number; pos: V3; esc: number}> = ({f, pos, esc}) => {
	const verde = mat('#3fa66b', 0.45, 0.1);
	const inclina = 0.45 + Math.sin(f * 0.12) * 0.08;
	return (
		<group position={pos} rotation={[0, -Math.PI / 2, 0]} scale={esc}>
			<group rotation={[inclina, 0, 0]}>
			<group position={[0, -0.13, -0.02]}>
			<P g={cilindro(0.1, 0.11, 0.2, 18)} m={verde} />
			<P g={toro(0.08, 0.016)} m={verde} p={[0, 0.1, -0.02]} r={[0, Math.PI / 2, 0]} />
			<P g={cilindro(0.016, 0.022, 0.26, 8)} m={verde} p={[0, 0.03, 0.17]} r={[1.0, 0, 0]} />
			<P g={cilindro(0.04, 0.02, 0.04, 10)} m={verde} p={[0, 0.1, 0.28]} r={[1.0, 0, 0]} />
			{[0, 1, 2, 3].map((i) => {
				const t = ((f * 0.06 + i * 0.25) % 1 + 1) % 1;
				return <P key={i} g={esfera(0.014)} m={mat('#8fd6ff', 0.2)} p={[0, 0.06 - t * 0.5 * Math.cos(inclina), 0.33 + t * 0.06 - t * 0.5 * Math.sin(inclina) * -0.3]} />;
			})}
			</group>
			</group>
		</group>
	);
};

// ---------------------------------------------------------------- estado común (parpadeo, boca, caminar)
function estadoAnim(f: number, semilla: number, o: {habla: boolean; parpadea: boolean; caminando: boolean; corriendo: boolean}) {
	let abre = 1;
	if (o.parpadea) {
		const T = 90;
		const t = f + Math.floor(hash(semilla) * T);
		const ciclo = Math.floor(t / T);
		const ini = 55 + Math.floor(hash(semilla * 3.7 + ciclo) * 28);
		const k = (t % T) - ini;
		if (k === 0 || k === 3) abre = 0.5;
		else if (k === 1 || k === 2) abre = 0;
	}
	let boca = 0;
	if (o.habla) {
		const r = hash(Math.floor(f / 3) * 7.31 + semilla);
		boca = r < 0.22 ? 0 : r < 0.6 ? 0.5 : 1;
	}
	const vel = o.corriendo ? 0.5 : o.caminando ? 0.3 : 0;
	const ph = (f + semilla * 10) * vel;
	const ampP = o.corriendo ? 0.95 : o.caminando ? 0.5 : 0;
	const pierna = Math.sin(ph) * ampP;
	const swing = Math.sin(ph) * (o.corriendo ? 1.1 : o.caminando ? 0.45 : 0) + (vel === 0 ? Math.sin(f * 0.05 + semilla) * 0.03 : 0);
	const bob = vel > 0 ? Math.abs(Math.sin(ph)) * (o.corriendo ? 0.07 : 0.035) : Math.sin(f * 0.08 + semilla) * 0.006;
	const inclina = o.corriendo ? 0.22 : o.caminando ? 0.04 : 0;
	return {abre, boca, pierna, swing, bob, inclina};
}

const claveCara = (rol: string, o: OpcCara) => `${rol}|${o.cara}|${o.abre}|${o.boca}|${o.mirar.toFixed(2)}|${o.bigote ? 1 : 0}|${o.piel}`;

// ---------------------------------------------------------------- cuerpo humano genérico
type CuerpoProps = {
	rol: Rol;
	med: Medidas;
	estilo: Estilo;
	cara: Cara;
	f: number;
	semilla: number;
	anim: ReturnType<typeof estadoAnim>;
	brazos: Brazos;
	mirar: number;
	colBrazo: ColBrazo;
	hombroX: number;
	ocultarTorso?: boolean;
	ocultarPiernas?: boolean;
	ocultarCabeza?: boolean;
	ocultarBrazos?: boolean;
	piernasAbiertas?: number;
	cabezaExtra?: {y?: number; rx?: number; bigote?: boolean; sombrero?: boolean; sinCuello?: boolean};
	children?: React.ReactNode;
};

const Cuerpo: React.FC<CuerpoProps> = (pr) => {
	const {med, estilo, anim, f} = pr;
	const yCadera = med.pierna.h;
	const yHombro = med.pierna.h + med.torso.h;
	const s0 = med.cabeza;
	const yBrazo = yHombro - med.brazo.w * 0.3;
	const ctxB: CtxBrazos = {
		hx: pr.hombroX,
		yH: yBrazo,
		yCara: yHombro + 0.02 + s0 / 2 + (pr.cabezaExtra?.y ?? 0),
		s: s0,
		zF: med.torso.d / 2,
		a: med.brazo.sup,
		b: med.brazo.mano > 0 ? med.brazo.inf + med.brazo.mano * 0.5 : med.brazo.inf * 0.85,
	};
	const poses = posesBrazos(pr.brazos, f, anim.swing, ctxB);
	const opc: OpcCara = {
		piel: estilo.piel,
		cara: pr.cara,
		abre: EXPR[pr.cara].ojo === 'fijo' ? 1 : anim.abre,
		boca: anim.boca,
		mirar: Math.round(pr.mirar * 4) / 4,
		bigote: pr.cabezaExtra?.bigote,
		pecas: estilo.pecas,
	};
	const s = med.cabeza;
	const abiertas = pr.piernasAbiertas ?? 0;
	return (
		<group>
			{/* piernas */}
			{pr.ocultarPiernas
				? null
				: ([1, -1] as const).map((lado) => (
						<group key={lado} position={[lado * (med.pierna.w / 2 + 0.012), yCadera, 0]} rotation={[lado * anim.pierna, 0, lado * abiertas]}>
							<P g={caja(med.pierna.w, med.pierna.h - 0.02, med.pierna.d, 0.03)} m={mat(estilo.pantalon)} p={[0, -med.pierna.h / 2 + 0.01, 0]} />
							<P g={caja(med.pierna.w * 1.06, med.pierna.h * 0.16, med.pierna.d * 1.25, 0.03)} m={mat(estilo.zapato, 0.5)} p={[0, -med.pierna.h + med.pierna.h * 0.08 + 0.005, med.pierna.d * 0.12]} />
							<P g={caja(med.pierna.w * 1.08, med.pierna.h * 0.05, med.pierna.d * 1.28, 0.012)} m={mat(estilo.suela, 0.6)} p={[0, -med.pierna.h + 0.012, med.pierna.d * 0.12]} />
						</group>
					))}
			{/* torso */}
			{pr.ocultarTorso ? null : (
				<group>
					<P g={caja(med.torso.w, med.torso.h, med.torso.d, 0.045)} m={mat(estilo.camisa)} p={[0, yCadera + med.torso.h / 2, 0]} />
					<P g={caja(med.torso.w * 1.01, med.torso.h * 0.14, med.torso.d * 1.02, 0.03)} m={mat(estilo.pantalon)} p={[0, yCadera + med.torso.h * 0.07, 0]} />
					<DetalleCamisa rol={pr.rol} med={med} estilo={estilo} />
				</group>
			)}
			{/* brazos */}
			{pr.ocultarBrazos
				? null
				: ([1, -1] as const).map((lado) => (
						<Brazo key={lado} lado={lado} x={pr.hombroX} y={yBrazo} pose={lado === 1 ? poses.L : poses.R} med={med.brazo} col={pr.colBrazo} />
					))}
			{pr.ocultarBrazos ? null : <Accesorios b={pr.brazos} obj={poses.obj} f={f} esc={med === AD ? 1 : 0.7} />}
			{/* cabeza */}
			{pr.ocultarCabeza ? null : (
				<group position={[0, yHombro + 0.02 + (pr.cabezaExtra?.y ?? 0), 0]}>
					{pr.cabezaExtra?.sinCuello ? null : <P g={caja(s * 0.3, 0.06, s * 0.3, 0.02)} m={mat(estilo.piel)} p={[0, 0, 0]} />}
					<group position={[0, s / 2, 0]} rotation={[pr.cabezaExtra?.rx ?? 0, pr.mirar * 0.3, Math.sin(f * 0.07 + pr.semilla) * 0.015]}>
						<Cabeza
							tam={s}
							estilo={estilo}
							clave={claveCara(pr.rol, opc)}
							opc={opc}
							semilla={pr.semilla}
							sombrero={pr.cabezaExtra?.sombrero}
							binoculares={pr.brazos === 'binoculares'}
						/>
					</group>
				</group>
			)}
			{pr.children}
		</group>
	);
};

const DetalleCamisa: React.FC<{rol: Rol; med: Medidas; estilo: Estilo}> = ({rol, med, estilo}) => {
	const z = med.torso.d / 2 + 0.004;
	const y0 = med.pierna.h;
	if (rol === 'NINO1')
		return <P g={caja(med.torso.w * 1.01, 0.06, med.torso.d * 1.02, 0.02)} m={mat(estilo.detalle)} p={[0, y0 + med.torso.h * 0.55, 0]} />;
	if (rol === 'NINO2')
		return <P g={caja(0.1, 0.09, 0.02, 0.01)} m={mat(estilo.detalle)} p={[med.torso.w * 0.22, y0 + med.torso.h * 0.68, z]} />;
	if (rol === 'NINO3')
		return (
			<group>
				<P g={caja(0.05, 0.16, 0.02, 0.01)} m={mat(estilo.detalle)} p={[-0.06, y0 + med.torso.h * 0.55, z]} />
				<P g={caja(0.05, 0.16, 0.02, 0.01)} m={mat(estilo.detalle)} p={[0.06, y0 + med.torso.h * 0.55, z]} />
			</group>
		);
	return null;
};

const colBrazoNino = (e: Estilo): ColBrazo => ({sup: e.piel, inf: e.piel, mano: e.piel, puno: e.camisa});

// ---------------------------------------------------------------- niño
const Nino: React.FC<{rol: 'NINO1' | 'NINO2' | 'NINO3'; cara: Cara; f: number; semilla: number; anim: ReturnType<typeof estadoAnim>; brazos: Brazos; mirar: number; piernasAbiertas?: number; ocultarCabeza?: boolean; cabezaExtra?: CuerpoProps['cabezaExtra']}> = (p) => {
	const e = ESTILO[p.rol];
	return (
		<Cuerpo
			rol={p.rol}
			med={NI}
			estilo={e}
			cara={p.cara}
			f={p.f}
			semilla={p.semilla}
			anim={p.anim}
			brazos={p.brazos}
			mirar={p.mirar}
			colBrazo={colBrazoNino(e)}
			hombroX={NI.torso.w / 2 + NI.brazo.w / 2 + 0.005}
			piernasAbiertas={p.piernasAbiertas}
			ocultarCabeza={p.ocultarCabeza}
			cabezaExtra={p.cabezaExtra}
		>
		</Cuerpo>
	);
};

// ---------------------------------------------------------------- gato de bloque (de pie, en dos patas)
const Gato: React.FC<{piel: PielGato; modo: ModoGato; f: number; patasArriba?: boolean; semilla: number}> = ({piel, modo, f, patasArriba, semilla}) => {
	const caraMat = useMatCara(`gato|${piel.base}|${modo}`, (ctx, S) => dibujarCaraGato(ctx, S, piel, modo));
	const pel = matPelaje(piel);
	const base = mat(piel.base, 0.75);
	const claro = mat(piel.hocico, 0.75);
	const s = 0.28;
	const mats = useMemo(() => [base, base, base, base, caraMat, base], [base, caraMat]);
	const tiembla = Math.sin(f * 1.3 + semilla) * 0.02;
	const cola = Math.sin(f * 0.15 + semilla) * 0.35;
	return (
		<group>
			{/* patas traseras */}
			{[-1, 1].map((l) => (
				<group key={l}>
					<P g={caja(0.11, 0.17, 0.13, 0.03)} m={pel} p={[l * 0.075, 0.095, 0]} />
					<P g={caja(0.12, 0.05, 0.17, 0.02)} m={claro} p={[l * 0.075, 0.025, 0.02]} />
				</group>
			))}
			{/* cuerpo */}
			<P g={caja(0.32, 0.32, 0.24, 0.06)} m={pel} p={[0, 0.34, 0]} />
			<P g={caja(0.15, 0.19, 0.02, 0.03)} m={claro} p={[0, 0.32, 0.121]} />
			{/* cola */}
			<group position={[0.1, 0.22, -0.12]} rotation={[-0.6, 0, -0.9 + cola]}>
				<P g={caja(0.07, 0.24, 0.07, 0.03)} m={pel} p={[0, 0.12, 0]} />
				<group position={[0, 0.24, 0]} rotation={[0, 0, 0.8]}>
					<P g={caja(0.07, 0.18, 0.07, 0.03)} m={base} p={[0, 0.09, 0]} />
				</group>
			</group>
			{/* patas delanteras */}
			{[-1, 1].map((l) => (
				<group key={l} position={[l * 0.2, 0.46, 0]} rotation={patasArriba ? [-0.12 + tiembla, 0, l * 2.95] : [-1.1 + tiembla, 0, l * 0.2]}>
					<P g={caja(0.09, 0.34, 0.1, 0.03)} m={pel} p={[0, -0.15, 0]} />
					<P g={caja(0.1, 0.07, 0.11, 0.03)} m={claro} p={[0, -0.335, 0]} />
				</group>
			))}
			{/* cabeza */}
			<group position={[0, 0.5 + s / 2, 0.01]} rotation={[0, 0, tiembla]}>
				<P g={caja(s * 1.15, s, s, s * 0.14)} m={mats} />
				{[-1, 1].map((l) => (
					<group key={l} position={[l * s * 0.36, s * 0.56, 0]} rotation={[0, Math.PI / 4, l * -0.18]}>
						<P g={piramide(s * 0.26, s * 0.34)} m={base} />
						<P g={piramide(s * 0.15, s * 0.22)} m={mat('#f6a7b8')} p={[s * 0.05, -s * 0.04, s * 0.05]} />
					</group>
				))}
			</group>
		</group>
	);
};

// ---------------------------------------------------------------- abrigo genérico (para PROTA y VECINO)
type AbrigoProps = {
	w: number; // ancho interior
	d: number; // fondo interior
	yArriba: number;
	yAbajo: number;
	color: string;
	oscuro: string;
	forro: string;
	abre: number;
	cinturon?: number; // y del cinturón (gabardina)
	gabardina?: boolean;
	vSuperior?: number; // alto de la abertura en V del pecho
	camisa?: string;
	balanceo?: number;
};
const Abrigo: React.FC<AbrigoProps> = (a) => {
	const t = 0.045;
	const H = a.yArriba - a.yAbajo;
	const yc = (a.yArriba + a.yAbajo) / 2;
	const m = mat(a.color, 0.75);
	const mo = mat(a.oscuro, 0.75);
	const forro = mat(a.forro, 0.85);
	const ang = suave(a.abre) * 1.95;
	const anchoHoja = a.w / 2 + t;
	const vs = a.vSuperior ?? 0.28;
	const gap = a.gabardina ? 0.14 : 0.12;
	const hoja = geo(`hoja${anchoHoja}|${a.yAbajo}|${a.yArriba}|${vs}|${gap}|${t}`, () => {
		const b = 0.012;
		const sh = new THREE.Shape();
		sh.moveTo(b, a.yAbajo + b);
		sh.lineTo(anchoHoja - b, a.yAbajo + b);
		sh.lineTo(anchoHoja - b, a.yArriba - vs);
		sh.lineTo(anchoHoja - gap, a.yArriba - b);
		sh.lineTo(b, a.yArriba - b);
		sh.closePath();
		const g = new THREE.ExtrudeGeometry(sh, {depth: t - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 2});
		g.translate(0, 0, -(t - 2 * b) / 2);
		g.computeVertexNormals();
		return g;
	});
	return (
		<group rotation={[0, 0, a.balanceo ?? 0]}>
			{/* espalda, costados, hombros (por dentro: forro) */}
			<P g={caja(a.w + 2 * t, H, t, 0.02)} m={m} p={[0, yc, -a.d / 2 - t / 2]} />
			<P g={caja(a.w, H - 0.02, 0.01, 0.004)} m={forro} p={[0, yc, -a.d / 2 + 0.006]} />
			{[-1, 1].map((l) => (
				<group key={l}>
					<P g={caja(t, H, a.d + 2 * t, 0.02)} m={m} p={[l * (a.w / 2 + t / 2), yc, 0]} />
					<P g={caja(0.01, H - 0.02, a.d, 0.004)} m={forro} p={[l * (a.w / 2 - 0.006), yc, 0]} />
				</group>
			))}
			{a.abre < 0.02 ? (
				<P g={caja(a.w + 2 * t + 0.02, 0.07, a.d + 2 * t + 0.02, 0.03)} m={m} p={[0, a.yArriba, 0]} />
			) : (
				<>
					<P g={caja(a.w + 2 * t + 0.02, 0.07, a.d * 0.35, 0.03)} m={m} p={[0, a.yArriba, -a.d / 2 + a.d * 0.12]} />
					{[-1, 1].map((l) => (
						<P key={l} g={caja(0.12, 0.07, a.d + 2 * t + 0.02, 0.03)} m={m} p={[l * (a.w / 2 - 0.02), a.yArriba, 0]} />
					))}
				</>
			)}
			{/* cuello levantado */}
			{[-1, 1].map((l) => (
				<P key={l} g={caja(0.05, a.gabardina ? 0.16 : 0.11, a.d * 0.8, 0.02)} m={mo} p={[l * a.w * 0.22, a.yArriba + 0.06, -0.01]} r={[0, 0, l * -0.25]} />
			))}
			<P g={caja(a.w * 0.5, a.gabardina ? 0.15 : 0.1, 0.05, 0.02)} m={mo} p={[0, a.yArriba + 0.06, -a.d / 2 + 0.02]} r={[0.2, 0, 0]} />
			{/* camisa visible en la V */}
			{a.camisa && a.abre < 0.05 ? <P g={caja(gap * 2 + 0.02, vs, 0.02, 0.01)} m={mat(a.camisa)} p={[0, a.yArriba - vs / 2, a.d / 2 + 0.005]} /> : null}
			{/* hojas delanteras con bisagra en el borde exterior (geometría en marco genérico: x crece hacia el centro) */}
			{([1, -1] as const).map((l) => {
				const L = Math.hypot(vs, gap);
				const th = Math.atan2(gap, vs);
				return (
					<group key={l} position={[l * (a.w / 2 + t), 0, a.d / 2 + t / 2]} rotation={[0, l * ang, 0]}>
						<group scale={[-l, 1, 1]}>
							<P g={hoja} m={m} />
							{/* solapa a lo largo del borde de la V */}
							<P
								g={caja(0.075, L + 0.03, 0.018, 0.008)}
								m={mo}
								p={[anchoHoja - gap / 2 - Math.cos(th) * 0.04, a.yArriba - vs / 2 - Math.sin(th) * 0.04, t / 2 + 0.006]}
								r={[0, 0, th]}
							/>
							{/* forro por dentro */}
							<P g={caja(anchoHoja - 0.02, H - 0.03, 0.008, 0.003)} m={forro} p={[anchoHoja / 2, yc, -t / 2 - 0.004]} />
							{/* botones */}
							{[0, 1, 2].map((i) => (
								<P key={i} g={cilindro(0.022, 0.022, 0.016, 12)} m={mat('#2a1d16', 0.4)} p={[anchoHoja - (a.gabardina ? 0.09 : 0.045), a.yArriba - vs - 0.07 - i * (H - vs) * 0.22, t / 2 + 0.008]} r={[Math.PI / 2, 0, 0]} />
							))}
							{a.gabardina ? (
								<P g={cilindro(0.022, 0.022, 0.016, 12)} m={mat('#2a1d16', 0.4)} p={[anchoHoja - 0.22, a.yArriba - vs - 0.07, t / 2 + 0.008]} r={[Math.PI / 2, 0, 0]} />
							) : null}
							{/* cinturón (mitad en cada hoja) */}
							{a.cinturon ? <P g={caja(anchoHoja + 0.005, 0.07, t + 0.02, 0.012)} m={mo} p={[anchoHoja / 2, a.cinturon, 0.005]} /> : null}
							{/* bolsillo */}
							<P g={caja(0.14, 0.025, 0.02, 0.008)} m={mo} p={[anchoHoja * 0.45, a.yAbajo + (H - vs) * (a.gabardina ? 0.55 : 0.4), t / 2 + 0.006]} />
						</group>
					</group>
				);
			})}
			{a.cinturon ? (
				<group>
					<P g={caja(a.w + 2 * t + 0.02, 0.07, t + 0.01, 0.012)} m={mo} p={[0, a.cinturon, -a.d / 2 - t / 2]} />
					{a.abre < 0.1 ? <P g={caja(0.11, 0.09, 0.03, 0.01)} m={mat('#c9a24a', 0.35, 0.5)} p={[0, a.cinturon, a.d / 2 + t + 0.012]} /> : null}
				</group>
			) : null}
		</group>
	);
};

// ---------------------------------------------------------------- PROTA
const Prota: React.FC<{cara: Cara; f: number; semilla: number; anim: ReturnType<typeof estadoAnim>; brazos: Brazos; mirar: number; abre: number}> = (p) => {
	const e = ESTILO.PROTA;
	const abierto = p.abre > 0.02;
	const yHombro = AD.pierna.h + AD.torso.h;
	// abierto: las mangas cuelgan vacías y la cabeza sube sostenida por el gato de arriba
	const brazos: Brazos = abierto ? 'abajo' : p.brazos;
	const sube = suave((p.abre - 0.2) / 0.6);
	const anim = abierto ? {...p.anim, swing: p.anim.swing * (1 - sube) + 0.25 * sube, pierna: 0} : p.anim;
	return (
		<group>
			<Cuerpo
				rol="PROTA"
				med={AD}
				estilo={e}
				cara={p.cara}
				f={p.f}
				semilla={p.semilla}
				anim={anim}
				brazos={brazos}
				mirar={p.mirar}
				colBrazo={{sup: MOSTAZA, inf: MOSTAZA, mano: abierto ? FORRO_PROTA : e.piel, puno: MOSTAZA_OSC}}
				hombroX={AD.torso.w / 2 + 0.045 + AD.brazo.w / 2 + 0.005}
				ocultarTorso={abierto}
				ocultarPiernas={abierto}
				cabezaExtra={{y: sube * 0.13, rx: -sube * 0.2, sinCuello: abierto}}
			>
			</Cuerpo>
			<Abrigo
				w={AD.torso.w}
				d={AD.torso.d}
				yArriba={yHombro}
				yAbajo={0.4}
				color={MOSTAZA}
				oscuro={MOSTAZA_OSC}
				forro={FORRO_PROTA}
				abre={p.abre}
				camisa={e.camisa}
				vSuperior={0.26}
				balanceo={Math.sin(p.f * 0.3) * p.anim.pierna * 0.02}
			/>
			{abierto ? (
				<group>
					{/* gato naranja abajo (sostiene al de arriba) */}
					<group position={[0, 0, 0.02]} scale={0.86}>
						<Gato piel={GATO_NARANJA} modo="apurado" f={p.f} patasArriba semilla={p.semilla + 1} />
					</group>
					{/* gato gris arriba, de pie en los hombros del naranja, sosteniendo la cabeza */}
					<group position={[0, 0.71, 0.0]} scale={0.76}>
						<Gato piel={GATO_GRIS} modo="ups" f={p.f} patasArriba semilla={p.semilla + 2} />
					</group>
				</group>
			) : null}
		</group>
	);
};

// ---------------------------------------------------------------- VECINO (3 niños en una gabardina)
const Vecino: React.FC<{cara: Cara; f: number; semilla: number; anim: ReturnType<typeof estadoAnim>; brazos: Brazos; mirar: number; abre: number}> = (p) => {
	const abierto = p.abre > 0.02;
	const ancho = 0.56;
	const fondo = 0.36;
	const yHombro = HOMBRO_VECINO;
	const mangaMed = {w: 0.17, d: 0.19, sup: 0.34, inf: 0.28, mano: 0.08};
	const hx = ancho / 2 + 0.045 + mangaMed.w / 2;
	const ctxB: CtxBrazos = {hx, yH: yHombro - 0.06, yCara: CARA_VECINO, s: NI.cabeza * K, zF: fondo / 2 + 0.05, a: mangaMed.sup, b: mangaMed.inf + mangaMed.mano * 0.5};
	const brazosV: Brazos = abierto ? 'abajo' : p.brazos === 'binoculares' ? 'abajo' : p.brazos;
	const poses = posesBrazos(brazosV, p.f, p.anim.swing, ctxB);
	const piel = ESTILO.NINO1.piel;
	const bal = Math.sin(p.f * 0.3 + p.semilla) * (p.anim.pierna !== 0 ? 0.03 : 0);
	const quietos = {...p.anim, pierna: 0, swing: 0};
	// pies que asoman: tenis del NINO3
	const paso = p.anim.pierna;
	return (
		<group>
			{/* cabeza (del NINO1) con bigote y sombrero, siempre visible */}
			{!abierto ? (
				<group position={[0, PILA.n1, 0]} scale={K}>
					<Nino rol="NINO1" cara={p.cara} f={p.f} semilla={p.semilla} anim={p.anim} brazos="abajo" mirar={p.mirar} cabezaExtra={{bigote: true, sombrero: true}} />
				</group>
			) : null}
			{abierto ? (
				<group>
					<group position={[0, PILA.n3, 0.02]} scale={K}>
						<Nino rol="NINO3" cara="sonrisaFija" f={p.f} semilla={p.semilla + 3} anim={quietos} brazos="cabeza" mirar={0.25} />
					</group>
					<group position={[0, PILA.n2, 0.0]} scale={K}>
						<Nino rol="NINO2" cara="miedo" f={p.f} semilla={p.semilla + 2} anim={quietos} brazos="cabeza" mirar={-0.25} piernasAbiertas={0.42} />
					</group>
					<group position={[0, PILA.n1, -0.01]} scale={K}>
						<Nino rol="NINO1" cara={p.cara} f={p.f} semilla={p.semilla} anim={{...quietos, abre: p.anim.abre, boca: p.anim.boca}} brazos={p.brazos === 'abajo' ? 'abajo' : p.brazos} mirar={p.mirar} piernasAbiertas={0.42} cabezaExtra={{bigote: true, sombrero: true}} />
					</group>
				</group>
			) : (
				<group>
					{[1, -1].map((l) => (
						<group key={l} position={[l * 0.08, 0, 0.12 + (l === 1 ? paso : -paso) * 0.08]}>
							<P g={caja(0.13, 0.07, 0.2, 0.025)} m={mat(ESTILO.NINO3.zapato, 0.5)} p={[0, 0.045, 0]} />
							<P g={caja(0.135, 0.022, 0.205, 0.008)} m={mat(ESTILO.NINO3.suela)} p={[0, 0.011, 0]} />
						</group>
					))}
				</group>
			)}
			<Abrigo
				w={ancho}
				d={fondo}
				yArriba={yHombro}
				yAbajo={0.07}
				color={GABARDINA}
				oscuro={GABARDINA_OSC}
				forro={FORRO_VECINO}
				abre={p.abre}
				cinturon={1.0}
				gabardina
				vSuperior={0.34}
				camisa="#e9e2d0"
				balanceo={bal}
			/>
			{/* mangas de la gabardina (brazos del "adulto") */}
			{([1, -1] as const).map((l) => {
				const pose = abierto ? {sx: 0.05, sz: l * 0.12, ex: 0} : l === 1 ? poses.L : poses.R;
				return <Brazo key={l} lado={l} x={hx} y={yHombro - 0.06} pose={pose} med={mangaMed} col={{sup: GABARDINA, inf: GABARDINA, mano: abierto ? GABARDINA_OSC : piel, puno: GABARDINA_OSC}} />;
			})}
			{abierto ? null : <Accesorios b={brazosV} obj={poses.obj} f={p.f} esc={0.9} />}
		</group>
	);
};

// ---------------------------------------------------------------- componente público
const SEMILLA: Record<Rol, number> = {PROTA: 1.3, VECINO: 4.1, NINO1: 7.7, NINO2: 9.2, NINO3: 11.9};

export const Bloque: React.FC<BloqueProps> = ({
	rol,
	position = [0, 0, 0],
	rotationY = 0,
	escala = 1,
	cara,
	habla = false,
	caminando = false,
	corriendo = false,
	brazos = 'abajo',
	mirar = 0,
	fase = 0,
	parpadea,
	abrigoAbierto = 0,
}) => {
	const frame = useCurrentFrame();
	const f = frame + fase;
	const semilla = SEMILLA[rol] + fase * 0.37;
	const caraFinal: Cara = cara ?? (rol === 'VECINO' ? 'sonrisaFija' : 'normal');
	const anim = estadoAnim(f, semilla, {habla, parpadea: parpadea ?? rol !== 'VECINO', caminando, corriendo});
	const abre = clamp01(abrigoAbierto);
	return (
		<group position={position} rotation={[0, rotationY, 0]} scale={escala}>
			<group position={[0, anim.bob, 0]} rotation={[anim.inclina, 0, 0]}>
				{rol === 'PROTA' ? (
					<Prota cara={caraFinal} f={f} semilla={semilla} anim={anim} brazos={brazos} mirar={mirar} abre={abre} />
				) : rol === 'VECINO' ? (
					<Vecino cara={caraFinal} f={f} semilla={semilla} anim={anim} brazos={brazos} mirar={mirar} abre={abre} />
				) : (
					<Nino rol={rol} cara={caraFinal} f={f} semilla={semilla} anim={anim} brazos={brazos} mirar={mirar} />
				)}
			</group>
		</group>
	);
};
