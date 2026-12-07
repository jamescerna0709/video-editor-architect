// Borrador: sintetiza desde cero la música y los efectos del reel "El vecino del 4B" (historia cómica:
// el vecino raro resulta ser tres niños en un abrigo; persecución a la azotea; giro: el narrador son dos gatos).
// Todo sale de matemática pura: osciladores, envolventes y ruido filtrado con un generador pseudoaleatorio con
// semilla. No descarga nada ni usa muestras ni voces reales, así que el audio es original y determinista.
// Escribe WAV PCM de 16 bits, 48 kHz, estéreo, en proyectos/2026-12-07-vecino/sonidos/.
//
// La música se arma por secciones para poder seguir a la narración:
//   npx tsx herramientas/borradores/sonidos-vecino.ts --secciones secciones.json
//   npx tsx herramientas/borradores/sonidos-vecino.ts --secciones '[{"id":"a","desde":0,"hasta":8,"tipo":"intro"}, ...]'
// Cada sección: {id, desde, hasta, tipo, boton?} en segundos absolutos, ordenadas y sin traslape.
// tipo: intro | misterio | tension | susto | persecucion | emotivo | final. `boton` (solo en 'final') es el
// instante absoluto del remate; si falta va 1.2 s después del inicio de la sección.
// Sin --secciones genera una pista demo de 66 s con secciones plausibles para el guion.
// Otras banderas: --solo-musica, --solo-sfx.
// (Las utilidades están copiadas de sonidos-detective.ts, que corre efectos al importarse.)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SR = 48000;
const TAU = Math.PI * 2;
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SALIDA = path.join(RAIZ, 'proyectos', '2026-12-07-vecino', 'sonidos');

type Estereo = { l: Float32Array; r: Float32Array };

// ---------- utilidades básicas ----------

const muestras = (seg: number) => Math.round(seg * SR);
const midiAHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

function estereo(seg: number): Estereo {
	const n = muestras(seg);
	return { l: new Float32Array(n), r: new Float32Array(n) };
}

/** PRNG mulberry32: rápido, con semilla y reproducible. */
function prng(semilla: number): () => number {
	let a = semilla >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Genera una voz mono llamando a fn(t) en orden (fn puede guardar estado: fase, filtros). */
function voz(seg: number, fn: (t: number) => number): Float32Array {
	const v = new Float32Array(Math.max(0, muestras(seg)));
	for (let i = 0; i < v.length; i++) v[i] = fn(i / SR);
	return v;
}

/** Suma una voz mono a un buffer estéreo en t0, con paneo de potencia constante (-1..1). */
function mezclar(dest: Estereo, v: Float32Array, t0: number, pan = 0, ganancia = 1): void {
	const i0 = muestras(t0);
	const a = ((pan + 1) * Math.PI) / 4;
	const gl = Math.cos(a) * Math.SQRT2 * ganancia;
	const gr = Math.sin(a) * Math.SQRT2 * ganancia;
	for (let i = 0; i < v.length; i++) {
		const j = i0 + i;
		if (j < 0) continue;
		if (j >= dest.l.length) break;
		dest.l[j] += v[i] * gl;
		dest.r[j] += v[i] * gr;
	}
}

/** Oscilador senoidal con fase acumulada (sirve para frecuencias que cambian). */
function oscilador(): (f: number) => number {
	let fase = 0;
	return (f) => {
		fase = (fase + f / SR) % 1;
		return Math.sin(TAU * fase);
	};
}

/** Diente de sierra de banda limitada (aditivo) con fase acumulada. */
function sierra(maxHz = 9000): (f: number) => number {
	let fase = 0;
	return (f) => {
		fase = (fase + f / SR) % 1;
		let s = 0;
		for (let h = 1; h * f < maxHz && h <= 40; h++) s += Math.sin(TAU * h * fase) / h;
		return s;
	};
}

/** Pasa-bajos de un polo con corte variable. */
function pasaBajos(): (x: number, fc: number) => number {
	let y = 0;
	return (x, fc) => {
		y += (1 - Math.exp((-TAU * fc) / SR)) * (x - y);
		return y;
	};
}

/** Pasa-banda biquad (RBJ, ganancia 0 dB en el centro) con centro y Q variables. */
function pasaBanda(): (x: number, fc: number, q: number) => number {
	let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
	return (x, fc, q) => {
		const w0 = (TAU * Math.min(fc, SR * 0.45)) / SR;
		const alfa = Math.sin(w0) / (2 * q);
		const a0 = 1 + alfa;
		const y = (alfa * x - alfa * x2 + 2 * Math.cos(w0) * y1 - (1 - alfa) * y2) / a0;
		x2 = x1; x1 = x;
		y2 = y1; y1 = y;
		return y;
	};
}

const ataque = (t: number, seg: number) => 1 - Math.exp(-t / (seg / 5));
/** Envolvente con ataque lineal y salida lineal antes de `seg` (nunca corta en seco). */
const ventana = (t: number, seg: number, a = 0.003, s = 0.03) => Math.max(0, Math.min(1, t / a, (seg - t) / s));
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const clamp01 = (u: number) => Math.max(0, Math.min(1, u));

function pico(b: Estereo): number {
	let p = 0;
	for (let i = 0; i < b.l.length; i++) p = Math.max(p, Math.abs(b.l[i]), Math.abs(b.r[i]));
	return p;
}

function normalizar(b: Estereo, dbfs: number): void {
	const p = pico(b);
	if (p === 0) return;
	const g = 10 ** (dbfs / 20) / p;
	for (let i = 0; i < b.l.length; i++) {
		b.l[i] *= g;
		b.r[i] *= g;
	}
}

/** Fundidos de entrada y salida (coseno) para evitar clics en los bordes. */
function fundidos(b: Estereo, entrada: number, salida: number): void {
	const n = b.l.length;
	const ne = muestras(entrada), ns = muestras(salida);
	for (let i = 0; i < ne && i < n; i++) {
		const g = 0.5 - 0.5 * Math.cos((Math.PI * i) / ne);
		b.l[i] *= g;
		b.r[i] *= g;
	}
	for (let i = 0; i < ns && i < n; i++) {
		const g = 0.5 - 0.5 * Math.cos((Math.PI * i) / ns);
		b.l[n - 1 - i] *= g;
		b.r[n - 1 - i] *= g;
	}
}

function escribirWav(nombre: string, b: Estereo, carpeta = SALIDA): void {
	const n = b.l.length;
	const datos = n * 4;
	const buf = Buffer.alloc(44 + datos);
	buf.write('RIFF', 0, 'ascii');
	buf.writeUInt32LE(36 + datos, 4);
	buf.write('WAVE', 8, 'ascii');
	buf.write('fmt ', 12, 'ascii');
	buf.writeUInt32LE(16, 16);
	buf.writeUInt16LE(1, 20); // PCM
	buf.writeUInt16LE(2, 22); // canales
	buf.writeUInt32LE(SR, 24);
	buf.writeUInt32LE(SR * 4, 28); // bytes por segundo
	buf.writeUInt16LE(4, 32); // bytes por cuadro
	buf.writeUInt16LE(16, 34); // bits
	buf.write('data', 36, 'ascii');
	buf.writeUInt32LE(datos, 40);
	const a16 = (x: number) => Math.round(Math.max(-1, Math.min(1, x)) * 32767);
	for (let i = 0; i < n; i++) {
		buf.writeInt16LE(a16(b.l[i]), 44 + i * 4);
		buf.writeInt16LE(a16(b.r[i]), 46 + i * 4);
	}
	fs.writeFileSync(path.join(carpeta, nombre), buf);
	console.log(`${nombre.padEnd(22)} ${(n / SR).toFixed(3)} s`);
}

/** Cierra un efecto: pico a -1 dBFS, fundidos cortos y escritura. */
function guardarSfx(nombre: string, b: Estereo, entrada = 0.002, salida = 0.012): void {
	fundidos(b, entrada, salida);
	normalizar(b, -1);
	escribirWav(nombre, b);
}

/** Reverb Schroeder pequeña (4 peines + 2 pasa-todo por canal), para dar sala sin ensuciar. */
function reverb(entrada: Estereo, envio: number, cola = 0.8): Estereo {
	const n = entrada.l.length;
	const salida = { l: new Float32Array(n), r: new Float32Array(n) };
	const canal = (x: Float32Array, y: Float32Array, extra: number) => {
		const peines = [1557, 1617, 1491, 1422].map((d) => d + extra);
		const acc = new Float32Array(n);
		for (const d of peines) {
			const buf = new Float32Array(d);
			let idx = 0, lp = 0;
			for (let i = 0; i < n; i++) {
				const out = buf[idx];
				lp = out * 0.6 + lp * 0.4; // amortiguación de agudos
				buf[idx] = x[i] * envio + lp * cola;
				idx = (idx + 1) % d;
				acc[i] += out * 0.25;
			}
		}
		for (const d of [225 + extra, 556 + extra]) {
			const buf = new Float32Array(d);
			let idx = 0;
			for (let i = 0; i < n; i++) {
				const bufout = buf[idx];
				const v = acc[i] + bufout * 0.5;
				acc[i] = bufout - v * 0.5;
				buf[idx] = v;
				idx = (idx + 1) % d;
			}
		}
		y.set(acc);
	};
	canal(entrada.l, salida.l, 0);
	canal(entrada.r, salida.r, 23);
	return salida;
}

// ---------- piezas reutilizables ----------

/** Campana brillante. */
function campana(f: number, seg: number, caida = 3): Float32Array {
	const parciales: [number, number, number][] = [
		[1, 1, caida], [2, 0.5, caida * 1.6], [3.01, 0.25, caida * 2.4], [4.17, 0.15, caida * 3.5],
	];
	return voz(seg, (t) => {
		let s = 0;
		for (const [r, a, d] of parciales) if (f * r < 18000) s += a * Math.sin(TAU * f * r * t) * Math.exp(-d * t);
		return s * ataque(t, 0.001);
	});
}

/** Golpe grave: seno con caída de tono + ruido grave corto. */
function thump(rng: () => number, fBase = 45, fExtra = 110, cuerpo = 0.07, seg = 0.3): Float32Array {
	const osc = oscilador();
	const lp = pasaBajos();
	return voz(seg, (t) => {
		const f = fBase + fExtra * Math.exp(-t / 0.025);
		const tono = osc(f) * Math.exp(-t / cuerpo);
		const ruido = lp(rng() * 2 - 1, 700) * Math.exp(-t / 0.012) * 1.5;
		return Math.tanh(1.5 * (tono + ruido)) * ataque(t, 0.0015) * ventana(t, seg, 0.0005, 0.03);
	});
}

/** Clic resonante (madera / mecanismo): ruido muy corto por un pasa-banda + un tono de cuerpo. */
function clic(rng: () => number, fc: number, q: number, caida: number, seg = 0.06, cuerpoHz = 0): Float32Array {
	const bp = pasaBanda();
	return voz(seg, (t) => {
		const exc = (rng() * 2 - 1) * Math.exp(-t / 0.0008);
		let s = bp(exc, fc, q) * 4 * Math.exp(-t / caida);
		if (cuerpoHz) s += 0.35 * Math.sin(TAU * cuerpoHz * t) * Math.exp(-t / (caida * 1.5));
		return s * ventana(t, seg, 0.0003, 0.005);
	});
}

/** Fuente "vocal" de dibujo animado: sierra con f0 variable por tres formantes en paralelo (sin voces reales). */
function vocal(
	seg: number,
	f0: (t: number) => number,
	formantes: (t: number) => [number, number, number],
	amp: (t: number) => number,
	rng: () => number,
	aire = 0.15,
): Float32Array {
	const src = sierra(7000);
	const bps = [pasaBanda(), pasaBanda(), pasaBanda()];
	const lp = pasaBajos();
	return voz(seg, (t) => {
		const a = amp(t);
		const s = src(f0(t)) + aire * lp(rng() * 2 - 1, 5000) * 3;
		const [f1, f2, f3] = formantes(t);
		const out = bps[0](s, f1, 6) * 1.0 + bps[1](s, f2, 9) * 0.7 + bps[2](s, f3, 12) * 0.35;
		return out * a;
	});
}

// ---------- efectos ----------

function whoosh(): Estereo {
	const seg = 0.6;
	const rng = prng(303);
	const b = estereo(seg);
	const bp = [pasaBanda(), pasaBanda(), pasaBanda(), pasaBanda()];
	for (let i = 0; i < b.l.length; i++) {
		const u = i / b.l.length;
		const fc = 400 * (2800 / 400) ** Math.sin((Math.PI / 2) * Math.min(1, u * 1.3));
		const env = Math.sin(Math.PI * u ** 0.8) ** 1.5;
		const izq = bp[1](bp[0](rng() * 2 - 1, fc, 1.4), fc, 1.4);
		const der = bp[3](bp[2](rng() * 2 - 1, fc * 1.04, 1.4), fc * 1.04, 1.4);
		const pan = ((-0.7 + 1.4 * u + 1) * Math.PI) / 4;
		b.l[i] = env * izq * Math.cos(pan) * Math.SQRT2;
		b.r[i] = env * der * Math.sin(pan) * Math.SQRT2;
	}
	return b;
}

/** Swoosh corto para cortes rápidos: ráfaga aguda que barre hacia arriba y cruza de izquierda a derecha. */
function swooshCorto(): Estereo {
	const seg = 0.24;
	const rng = prng(313);
	const b = estereo(seg);
	const bp = [pasaBanda(), pasaBanda(), pasaBanda(), pasaBanda()];
	for (let i = 0; i < b.l.length; i++) {
		const u = i / b.l.length;
		const fc = 900 * (6500 / 900) ** (u ** 0.7);
		const env = Math.sin(Math.PI * Math.min(1, u ** 0.6)) ** 2;
		const izq = bp[1](bp[0](rng() * 2 - 1, fc, 1.1), fc, 1.1);
		const der = bp[3](bp[2](rng() * 2 - 1, fc * 1.06, 1.1), fc * 1.06, 1.1);
		const pan = ((-0.9 + 1.8 * u + 1) * Math.PI) / 4;
		b.l[i] = env * izq * Math.cos(pan) * Math.SQRT2;
		b.r[i] = env * der * Math.sin(pan) * Math.SQRT2;
	}
	return b;
}

function pop(): Estereo {
	const b = estereo(0.15);
	const osc = oscilador();
	mezclar(b, voz(0.15, (t) => {
		const f = 300 + 1100 * Math.exp(-t / 0.018);
		const s = osc(f);
		return (s + 0.2 * s * s) * ataque(t, 0.001) * Math.exp(-t / 0.035);
	}), 0);
	return b;
}

/** Boing de resorte: tono que sube con vibrato rápido que se va calmando, más un "twang" metálico. */
function boing(): Estereo {
	const seg = 0.7;
	const b = estereo(seg);
	const osc = oscilador(), osc2 = oscilador();
	mezclar(b, voz(seg, (t) => {
		const base = 150 + 170 * (1 - Math.exp(-t / 0.12));
		const vib = 1 + 0.18 * Math.exp(-t / 0.22) * Math.sin(TAU * 16 * t);
		const f = base * vib;
		const s = osc(f) + 0.35 * osc2(f * 2.01) * Math.exp(-t / 0.15);
		return Math.tanh(1.4 * s) * ataque(t, 0.002) * Math.exp(-t / 0.28);
	}), 0);
	return b;
}

/** Puerta que rechina: fricción a saltos (tren de impulsos con periodo que varía) por resonancias de madera. */
function puertaChirrido(): Estereo {
	const seg = 1.2;
	const rng = prng(505);
	const b = estereo(seg);
	const res = [pasaBanda(), pasaBanda(), pasaBanda(), pasaBanda()];
	let fase = 0;
	const v = voz(seg, (t) => {
		const u = t / seg;
		// tono del rechinido: sube, se atora, baja
		const f = 260 + 330 * Math.sin(Math.PI * Math.min(1, u * 1.15)) + 60 * Math.sin(TAU * 1.7 * t) + 25 * (rng() - 0.5);
		fase += f / SR;
		let imp = 0;
		if (fase >= 1) {
			fase -= 1;
			imp = 0.7 + 0.6 * rng(); // cada "salto" con fuerza distinta
		}
		const presion = Math.sin(Math.PI * clamp01(u * 1.05)) ** 0.5 * (0.6 + 0.4 * Math.sin(TAU * 3.1 * t) ** 2);
		const x = imp * presion;
		return res[0](x, 820, 8) * 1.2 + res[1](x, 1450, 10) + res[2](x, 2600, 12) * 0.8 + res[3](x, 3900, 14) * 0.4;
	});
	mezclar(b, v, 0, -0.1, 1);
	mezclar(b, clic(rng, 1200, 5, 0.012, 0.06, 180), 0.0, 0.1, 0.25); // pestillo
	return b;
}

/** Un paso: talón (golpe sordo) + punta (roce corto). */
function paso(rng: () => number, fuerza: number, rapido: boolean): Float32Array {
	const seg = rapido ? 0.12 : 0.2;
	const bp = pasaBanda(), bp2 = pasaBanda(), lp = pasaBajos();
	const toe = rapido ? 0.03 : 0.07;
	return voz(seg, (t) => {
		const r = rng() * 2 - 1;
		const talon = bp(r, rapido ? 260 : 380, 1.4) * Math.exp(-t / (rapido ? 0.018 : 0.012)) * 3;
		const golpe = lp(r, 160) * Math.exp(-t / 0.02) * (rapido ? 5 : 2);
		const tt = t - toe;
		const punta = tt > 0 ? bp2(r, 1600, 1.2) * Math.exp(-tt / 0.01) * 0.9 : 0;
		return (talon + golpe + punta) * fuerza * ventana(t, seg, 0.001, 0.02);
	});
}

function pasos(): Estereo {
	const rng = prng(606);
	const b = estereo(1.5);
	const tiempos = [0.04, 0.37, 0.72, 1.05];
	tiempos.forEach((t0, k) => mezclar(b, paso(rng, 0.6 + 0.2 * rng(), false), t0 + 0.02 * rng(), k % 2 ? 0.2 : -0.2, 1));
	return b;
}

function pasosCorrer(): Estereo {
	const rng = prng(616);
	const b = estereo(1.5);
	for (let k = 0, t0 = 0.02; t0 < 1.36; k++, t0 += 0.135 + 0.01 * (rng() - 0.5))
		mezclar(b, paso(rng, 0.8 + 0.2 * rng(), true), t0, k % 2 ? 0.25 : -0.25, 1);
	return b;
}

/** Riser de tensión: ruido que barre hacia arriba + sierra que sube dos octavas con trémolo que se acelera. */
function riser(): Estereo {
	const seg = 1.5;
	const rng = prng(707);
	const b = estereo(seg);
	const bp = [pasaBanda(), pasaBanda()];
	const s1 = sierra(9000), s2 = sierra(9000);
	const lp = [pasaBajos(), pasaBajos()];
	let ftrem = 0;
	for (let i = 0; i < b.l.length; i++) {
		const t = i / SR;
		const u = t / seg;
		const crece = u ** 2;
		const fc = 300 * (7000 / 300) ** u;
		ftrem += (4 + 22 * u) / SR;
		const trem = 0.7 + 0.3 * Math.sin(TAU * ftrem);
		const f = 110 * 4 ** (u ** 1.3);
		const tono = (lp[0](s1(f), 500 + 4000 * u) + lp[1](s2(f * 1.007), 500 + 4000 * u)) * 0.35;
		const nl = bp[0](rng() * 2 - 1, fc, 1.5) * 1.2;
		const nr = bp[1](rng() * 2 - 1, fc * 1.03, 1.5) * 1.2;
		b.l[i] = (tono * trem + nl) * crece;
		b.r[i] = (tono * trem + nr) * crece;
	}
	return b;
}

/** Golpe grave dramático: sub largo que baja + golpe de cuerpo + ruido + "braam" breve, con sala. */
function golpeGrave(): Estereo {
	const seg = 2.2;
	const rng = prng(808);
	const seco = estereo(seg);
	const osc = oscilador();
	mezclar(seco, voz(seg, (t) => {
		const f = 38 + 40 * Math.exp(-t / 0.06);
		return Math.tanh(1.6 * osc(f) * Math.exp(-t / 0.7)) * ataque(t, 0.002) * ventana(t, seg, 0.001, 0.3);
	}), 0, 0, 1);
	mezclar(seco, thump(rng, 55, 160, 0.12, 0.5), 0, 0, 0.8);
	const lp = pasaBajos();
	mezclar(seco, voz(0.6, (t) => lp(rng() * 2 - 1, 1200) * Math.exp(-t / 0.05) * 1.6), 0, 0, 0.7);
	const sw = [sierra(3000), sierra(3000), sierra(3000)];
	const lpb = pasaBajos();
	mezclar(seco, voz(1.2, (t) => {
		const fc = 200 + 900 * Math.exp(-t / 0.15);
		const s = sw[0](midiAHz(33)) + sw[1](midiAHz(33) * 1.01) + 0.6 * sw[2](midiAHz(40));
		return lpb(s, fc) * ataque(t, 0.01) * Math.exp(-t / 0.35) * 0.5;
	}), 0, 0, 0.6);
	const rv = reverb(seco, 0.35, 0.82);
	const b = estereo(seg);
	for (let i = 0; i < b.l.length; i++) {
		b.l[i] = seco.l[i] + rv.l[i];
		b.r[i] = seco.r[i] + rv.r[i];
	}
	return b;
}

/**
 * Rayón de vinilo: un "disco" sintético (ruido + tono armónico) leído a velocidad variable (adelante, atrás,
 * adelante, parado), con el filtro abriéndose cuanto más rápido gira.
 */
function recordScratch(): Estereo {
	const seg = 0.5;
	const rng = prng(909);
	const largoDisco = SR * 2;
	const disco = new Float32Array(largoDisco);
	const lpd = pasaBajos();
	for (let i = 0; i < largoDisco; i++) {
		const t = i / SR;
		const tono = Math.sin(TAU * 196 * t) + 0.5 * Math.sin(TAU * 392 * t) + 0.3 * Math.sin(TAU * 587 * t);
		disco[i] = 0.5 * tono + lpd(rng() * 2 - 1, 3000) * 1.2;
	}
	const leer = (p: number) => {
		const x = ((p % largoDisco) + largoDisco) % largoDisco;
		const i = Math.floor(x), fr = x - i;
		return disco[i] * (1 - fr) + disco[(i + 1) % largoDisco] * fr;
	};
	// perfil de velocidad: tirón adelante, regreso rápido, tirón y freno
	const vel = (t: number) => {
		if (t < 0.12) return 1 + 2.2 * Math.sin((Math.PI * t) / 0.12);
		if (t < 0.24) return -3.2 * Math.sin((Math.PI * (t - 0.12)) / 0.12);
		if (t < 0.4) return 2.6 * Math.sin((Math.PI * (t - 0.24)) / 0.16);
		return 0.3 * Math.exp(-(t - 0.4) / 0.03);
	};
	let p = SR * 0.5;
	const bp = pasaBanda();
	const v = voz(seg, (t) => {
		const s = vel(t);
		p += s;
		const x = leer(p);
		const fc = 500 + 1600 * Math.min(3, Math.abs(s));
		return bp(x, fc, 0.9) * Math.min(1, Math.abs(s) * 0.8 + 0.1) * 1.6;
	});
	const b = estereo(seg);
	mezclar(b, v, 0, 0, 1);
	return b;
}

/** Risitas: tres ráfagas de "ja/je/ji" sintéticas a tres alturas distintas (todo formantes, sin voces reales). */
function risitas(): Estereo {
	const rng = prng(1010);
	const b = estereo(1.75);
	const rafagas: { t0: number; f0: number; form: [number, number, number]; pan: number; n: number }[] = [
		{ t0: 0.0, f0: 330, form: [760, 1300, 2600], pan: -0.4, n: 4 }, // "ja" grave
		{ t0: 0.58, f0: 470, form: [520, 1900, 2700], pan: 0.35, n: 4 }, // "je" media
		{ t0: 1.12, f0: 660, form: [330, 2400, 3100], pan: 0.0, n: 4 }, // "ji" aguda
	];
	for (const r of rafagas) {
		const sil = 0.115;
		const seg = r.n * sil + 0.08;
		const v = vocal(
			seg,
			(t) => {
				const k = Math.floor(t / sil);
				const tt = t - k * sil;
				return r.f0 * (1 + 0.12 * Math.exp(-tt / 0.03)) * (1 - 0.035 * k); // cada sílaba cae un poco
			},
			() => r.form,
			(t) => {
				const k = Math.floor(t / sil);
				if (k >= r.n) return 0;
				const tt = t - k * sil;
				return Math.min(1, tt / 0.008) * Math.exp(-tt / 0.045) * (1 - 0.12 * k);
			},
			rng,
			0.25,
		);
		mezclar(b, v, r.t0, r.pan, 1);
	}
	return b;
}

/** Grillos de noche, 2 s: varios grillos con trinos de pulsos a ~4.5 kHz, paneados, y un fondo de noche. */
function grillos(): Estereo {
	const rng = prng(1909);
	const seg = 2.0;
	const b = estereo(seg);
	const bichos = [
		{ f: 4300, pan: -0.6, periodo: 0.42, pulsos: 3, g: 0.5, fase: 0.05 },
		{ f: 4750, pan: 0.5, periodo: 0.55, pulsos: 4, g: 0.35, fase: 0.21 },
		{ f: 3900, pan: 0.1, periodo: 0.7, pulsos: 3, g: 0.25, fase: 0.4 },
	];
	for (const g of bichos) {
		for (let t0 = g.fase; t0 < seg - 0.15; t0 += g.periodo * (0.95 + 0.1 * rng())) {
			for (let p = 0; p < g.pulsos; p++) {
				const largo = 0.018;
				const f = g.f * (1 + 0.01 * (rng() - 0.5));
				mezclar(b, voz(largo, (t) => Math.sin(TAU * f * t) * Math.sin((Math.PI * t) / largo) ** 2), t0 + p * 0.03, g.pan, g.g);
			}
		}
	}
	const lp = [pasaBajos(), pasaBajos()];
	for (let i = 0; i < b.l.length; i++) {
		b.l[i] += lp[0](rng() * 2 - 1, 400) * 0.08;
		b.r[i] += lp[1](rng() * 2 - 1, 400) * 0.08;
	}
	return b;
}

/** Regadera: siseo del chorro + cientos de gotitas (clics agudos al azar) sobre hojas. */
function aguaRegadera(): Estereo {
	const seg = 1.5;
	const rng = prng(1111);
	const b = estereo(seg);
	const env = (t: number) => Math.min(1, t / 0.15) * Math.min(1, Math.max(0, seg - t) / 0.3);
	const hp = [pasaBajos(), pasaBajos()], bp = [pasaBanda(), pasaBanda()];
	for (let i = 0; i < b.l.length; i++) {
		const t = i / SR;
		const rl = rng() * 2 - 1, rr = rng() * 2 - 1;
		b.l[i] = (bp[0](rl - hp[0](rl, 2500), 5500, 0.8)) * 0.35 * env(t);
		b.r[i] = (bp[1](rr - hp[1](rr, 2500), 5800, 0.8)) * 0.35 * env(t);
	}
	let t0 = 0.02;
	while (t0 < seg - 0.05) {
		const f = 1800 + rng() * 4200;
		const osc = oscilador();
		const g = (0.15 + 0.35 * rng()) * env(t0);
		const largo = 0.012 + rng() * 0.012;
		mezclar(b, voz(largo, (t) => osc(f * (1 + 1.5 * t / largo)) * Math.exp(-t / (largo * 0.3)) * ventana(t, largo, 0.0005, 0.003)), t0, rng() * 1.6 - 0.8, g);
		t0 += 0.003 + rng() * 0.009;
	}
	return b;
}

/** Abrigo que ondea: tres aletazos de tela (ruido medio con modulación) + un "fump" grave. */
function abrigo(): Estereo {
	const seg = 0.4;
	const rng = prng(1212);
	const b = estereo(seg);
	const bp = pasaBanda(), lp = pasaBajos();
	mezclar(b, voz(seg, (t) => {
		const r = rng() * 2 - 1;
		const aleteo = Math.max(0, Math.sin(TAU * 11 * t)) ** 3;
		const tela = bp(r, 900 + 1200 * aleteo, 0.9) * (0.4 + 1.2 * aleteo);
		const fump = lp(r, 220) * Math.exp(-t / 0.05) * 6;
		return (tela + fump) * Math.min(1, t / 0.01) * Math.exp(-t / 0.18);
	}), 0, 0, 1);
	return b;
}

/** Maullido de caricatura: sierra con f0 que sube y cae, formantes de "i" → "a" → "u" ("mi-a-u"), vibrato. */
function maullido(): Estereo {
	const seg = 0.8;
	const rng = prng(1313);
	const b = estereo(seg);
	const formI: [number, number, number] = [320, 2300, 3100];
	const formA: [number, number, number] = [850, 1450, 2700];
	const formU: [number, number, number] = [380, 850, 2500];
	const v = vocal(
		seg,
		(t) => {
			const u = t / seg;
			const contorno = u < 0.35 ? lerp(520, 820, u / 0.35) : lerp(820, 470, (u - 0.35) / 0.65);
			return contorno * (1 + 0.025 * Math.min(1, t / 0.25) * Math.sin(TAU * 6.5 * t));
		},
		(t) => {
			const u = t / seg;
			const a = u < 0.4 ? clamp01(u / 0.4) : 1;
			const c = clamp01((u - 0.55) / 0.4);
			return [0, 1, 2].map((k) => lerp(lerp(formI[k], formA[k], a), formU[k], c)) as [number, number, number];
		},
		(t) => Math.min(1, t / 0.04) * Math.min(1, Math.max(0, seg - t) / 0.18) * (0.8 + 0.2 * Math.sin(Math.PI * t / seg)),
		rng,
		0.12,
	);
	mezclar(b, v, 0, 0, 1);
	return b;
}

function ding(): Estereo {
	const b = estereo(1.2);
	mezclar(b, campana(1568, 1.2, 2.6), 0, -0.05, 0.8);
	mezclar(b, campana(3136, 0.6, 5), 0, 0.05, 0.2);
	return b;
}

// ---------- música por secciones ----------

const TIPOS = ['intro', 'misterio', 'tension', 'susto', 'persecucion', 'emotivo', 'final'] as const;
type Tipo = (typeof TIPOS)[number];
type Seccion = { id: string; desde: number; hasta: number; tipo: Tipo; boton?: number };

/** Secciones por defecto (demo de 66 s) pensadas para el guion de src/borradores/vecino/guion.json. */
const SECCIONES_DEMO: Seccion[] = [
	{ id: 'edificio-raro', desde: 0, hasta: 9, tipo: 'intro' },
	{ id: 'saludo-dias-risa', desde: 9, hasta: 24, tipo: 'misterio' },
	{ id: 'puerta', desde: 24, hasta: 30.5, tipo: 'tension' },
	{ id: 'grito', desde: 30.5, hasta: 32.5, tipo: 'susto' },
	{ id: 'quien-excusa', desde: 32.5, hasta: 38.5, tipo: 'misterio' },
	{ id: 'revela', desde: 38.5, hasta: 40.5, tipo: 'susto' },
	{ id: 'huida-persecucion', desde: 40.5, hasta: 50, tipo: 'persecucion' },
	{ id: 'ruego-secreto', desde: 50, hasta: 61, tipo: 'emotivo' },
	{ id: 'giro', desde: 61, hasta: 66, tipo: 'final', boton: 62.6 },
];

function salirConError(frase: string): never {
	console.error(frase);
	process.exit(2);
}

function leerSecciones(arg: string): Seccion[] {
	let texto = arg.trim();
	if (!texto.startsWith('[')) {
		if (!fs.existsSync(texto)) salirConError(`No encontré el archivo de secciones ${texto}; pasa una ruta válida o el JSON entre comillas.`);
		texto = fs.readFileSync(texto, 'utf8');
	}
	let datos: unknown;
	try {
		datos = JSON.parse(texto);
	} catch {
		salirConError('El JSON de --secciones no se pudo leer; revisa que sea un arreglo de {id, desde, hasta, tipo}.');
	}
	if (!Array.isArray(datos) || datos.length === 0) salirConError('--secciones debe ser un arreglo con al menos una sección {id, desde, hasta, tipo}.');
	const secs = (datos as Record<string, unknown>[]).map((d, k) => {
		const tipo = d.tipo as Tipo;
		if (typeof d.desde !== 'number' || typeof d.hasta !== 'number' || !(d.hasta > d.desde) || d.desde < 0)
			salirConError(`La sección ${k} necesita desde < hasta en segundos (desde ≥ 0); corrige sus tiempos.`);
		if (!TIPOS.includes(tipo)) salirConError(`La sección ${k} tiene tipo "${String(d.tipo)}"; usa uno de: ${TIPOS.join(', ')}.`);
		return { id: String(d.id ?? `s${k}`), desde: d.desde, hasta: d.hasta, tipo, boton: typeof d.boton === 'number' ? d.boton : undefined };
	});
	for (let k = 1; k < secs.length; k++)
		if (secs[k].desde < secs[k - 1].hasta - 1e-6) salirConError(`Las secciones ${secs[k - 1].id} y ${secs[k].id} se traslapan o no van en orden; ordénalas por tiempo.`);
	return secs;
}

/** Contexto que recibe cada sección: dónde va, su buffer seco y su envío a reverb (en tiempo local). */
type Ctx = { dur: number; seco: Estereo; envio: Estereo; rng: () => number; sec: Seccion; sigTipo?: Tipo };

// --- instrumentos ---
const marimba = (f: number, seg: number) =>
	voz(seg, (t) =>
		(Math.sin(TAU * f * t) * Math.exp(-t / 0.28) + 0.35 * Math.sin(TAU * 3.93 * f * t) * Math.exp(-t / 0.04) +
			0.12 * Math.sin(TAU * 9.2 * f * t) * Math.exp(-t / 0.008)) * ventana(t, seg, 0.0015, 0.03));
const pizzicato = (f: number, seg: number) =>
	voz(seg, (t) => {
		let s = 0;
		for (let h = 1; h <= 5; h++) s += (Math.sin(TAU * h * f * t) / h) * Math.exp(-t * (6 + h * 6));
		return s * ventana(t, seg, 0.002, 0.03);
	});
const xilofono = (f: number, seg: number) =>
	voz(seg, (t) =>
		(Math.sin(TAU * f * t) * Math.exp(-t / 0.12) + 0.25 * Math.sin(TAU * 3 * f * t) * Math.exp(-t / 0.03)) * ventana(t, seg, 0.001, 0.02));
const bajoStaccato = (f: number, seg: number) => {
	const s = sierra(3000);
	const lp = pasaBajos();
	return voz(seg, (t) => lp(s(f), 250 + 900 * Math.exp(-t / 0.04)) * ventana(t, seg, 0.002, 0.02) * Math.exp(-t / 0.2));
};
const contrabajo = (f: number, seg: number, rng: () => number) => {
	let fase = 0;
	const lp = pasaBajos();
	return voz(seg, (t) => {
		const ff = f * (1 + 0.015 * Math.exp(-t / 0.02));
		fase = (fase + ff / SR) % 1;
		const s = Math.sin(TAU * fase) + 0.5 * Math.sin(2 * TAU * fase) * Math.exp(-t / 0.15) +
			0.25 * Math.sin(3 * TAU * fase) * Math.exp(-t / 0.08);
		const dedo = lp((rng() * 2 - 1) * Math.exp(-t / 0.004), 900) * 0.6;
		return (s * Math.exp(-t / 0.5) + dedo) * ventana(t, seg, 0.004, 0.04);
	});
};
const bombo = (g = 1) => {
	const osc = oscilador();
	return voz(0.35, (t) => g * Math.tanh(1.3 * osc(48 + 80 * Math.exp(-t / 0.025)) * Math.exp(-t / 0.14)) * ventana(t, 0.35, 0.001, 0.04));
};
const caja = (rng: () => number, g = 1, larga = false) => {
	const bp = pasaBanda(), lp = pasaBajos();
	const seg = larga ? 0.22 : 0.12;
	return voz(seg, (t) => {
		const r = rng() * 2 - 1;
		const cuerpo = Math.sin(TAU * 190 * t) * Math.exp(-t / 0.03) * 0.6;
		const cuerdas = (r - lp(r, 1800)) * Math.exp(-t / (larga ? 0.07 : 0.04));
		return g * (cuerpo + bp(cuerdas, 3500, 0.7) * 2.4) * ventana(t, seg, 0.0005, 0.02);
	});
};
const hat = (rng: () => number, g = 1) => {
	const lp = pasaBajos();
	return voz(0.05, (t) => {
		const r = rng() * 2 - 1;
		return g * (r - lp(r, 7000)) * Math.exp(-t / 0.012) * ventana(t, 0.05, 0.0003, 0.01);
	});
};
const pad = (frecs: number[], seg: number, fc: (t: number) => number, ataqueSeg = 0.4) => {
	const osc = frecs.map(() => [sierra(4000), sierra(4000)] as const);
	const lp1 = pasaBajos(), lp2 = pasaBajos();
	return voz(seg, (t) => {
		let s = 0;
		frecs.forEach((f, k) => (s += osc[k][0](f * 0.997) + osc[k][1](f * 1.003)));
		const env = Math.min(1, t / ataqueSeg) * Math.min(1, Math.max(0, seg - t) / 0.3);
		const c = fc(t);
		return lp2(lp1(s, c), c) * env / frecs.length;
	});
};
const pianoSuave = (f: number, seg: number) =>
	voz(seg, (t) => {
		const s = Math.sin(TAU * f * t) * Math.exp(-t / 1.4) + 0.4 * Math.sin(TAU * 2.003 * f * t) * Math.exp(-t / 0.7) +
			0.15 * Math.sin(TAU * 3.01 * f * t) * Math.exp(-t / 0.35);
		return s * ventana(t, seg, 0.006, 0.3);
	});

/** Corta notas a la sección: devuelve false si t0 no cabe. */
const cabe = (c: Ctx, t0: number, margen = 0.04) => t0 >= 0 && t0 < c.dur - margen;
const nota = (c: Ctx, v: Float32Array, t0: number, pan: number, g: number, envia = 0) => {
	if (!cabe(c, t0)) return;
	mezclar(c.seco, v, t0, pan, g);
	if (envia) mezclar(c.envio, v, t0, pan, g * envia);
};

// acordes: [raíz MIDI, tonos]
type Acorde = [number, number[]];
const C: Acorde = [48, [0, 4, 7]], Am: Acorde = [45, [0, 3, 7]], F: Acorde = [41, [0, 4, 7]], G: Acorde = [43, [0, 4, 7]];
const E7: Acorde = [40, [0, 4, 7, 10]], Dm: Acorde = [50, [0, 3, 7]];

/** intro: marimba juguetona y curiosa en Do mayor a 112 BPM, pizzicato de bajo y un taquito de madera. */
function secIntro(c: Ctx): void {
	const T = 60 / 112, COMP = T * 4;
	const prog = [C, Am, F, G];
	// motivo de dos compases en corcheas: [corchea, índice de tono del acorde (+octava*10), dur en corcheas]
	const motivo: [number, number, number][][] = [
		[[0, 2, 1], [1, 0, 1], [3, 1, 1], [4, 2, 1], [6, 12, 2]],
		[[0, 11, 1], [2, 2, 1], [3, 1, 1], [5, 0, 1], [6, 1, 1], [7, 2, 1]],
	];
	const nComp = Math.ceil(c.dur / COMP);
	for (let k = 0; k < nComp; k++) {
		const t0 = k * COMP;
		const [raiz, tonos] = prog[k % 4];
		// bajo pizzicato en 1 y 3 (raíz, quinta)
		nota(c, pizzicato(midiAHz(raiz - 12 + 12), T * 0.9), t0, -0.1, 0.5, 0.2);
		nota(c, pizzicato(midiAHz(raiz + 7), T * 0.9), t0 + 2 * T, -0.1, 0.4, 0.2);
		// madera en los contratiempos
		for (let b = 0; b < 4; b++) nota(c, clic(c.rng, 1700, 7, 0.01, 0.05, 700), t0 + b * T + T / 2, 0.35, 0.09);
		// marimba: motivo (se apaga el primer compás para que entre la voz con aire)
		if (k === 0) continue;
		for (const [ch, idx, d] of motivo[k % 2]) {
			const oct = Math.floor(idx / 10);
			const m = raiz + 24 + tonos[(idx % 10) % tonos.length] + 12 * oct;
			nota(c, marimba(midiAHz(m), d * T * 0.5 + 0.25), t0 + ch * T * 0.5, 0.2, 0.22, 0.5);
		}
	}
}

/** misterio: punteos sigilosos de detective en La menor (100 BPM), pasos cromáticos y tic de reloj. */
function secMisterio(c: Ctx): void {
	const T = 60 / 100, COMP = T * 4;
	const prog = [Am, Am, F, E7];
	const nComp = Math.ceil(c.dur / COMP);
	// línea de bajo de puntitas: corcheas separadas, cromatismo hacia la siguiente raíz
	const linea = (raiz: number, sig: number) => [raiz, raiz + 7, raiz + 3, raiz + 7, raiz, raiz + 3, sig + 2, sig + 1];
	for (let k = 0; k < nComp; k++) {
		const t0 = k * COMP;
		const [raiz] = prog[k % 4];
		const [sig] = prog[(k + 1) % 4];
		linea(raiz, sig).forEach((m, j) => {
			if (j % 2 === 1 && j !== 7 && k % 2 === 0) return; // compases alternos más vacíos
			nota(c, pizzicato(midiAHz(m), T * 0.35), t0 + j * T * 0.5, -0.15, 0.55, 0.25);
		});
		for (let b = 0; b < 4; b++) nota(c, clic(c.rng, b % 2 ? 2300 : 3200, 9, 0.009, 0.06, b % 2 ? 650 : 900), t0 + b * T, b % 2 ? 0.3 : -0.3, 0.08);
		// punteo agudo cada dos compases: bajada cromática "de puntitas"
		if (k % 2 === 1) {
			[76, 75, 74, 71].forEach((m, j) => nota(c, pizzicato(midiAHz(m), 0.3), t0 + (2 + j * 0.5) * T, 0.3, 0.22, 0.5));
		}
		// marimba grave en el 1 cada cuatro compases
		if (k % 4 === 0) nota(c, marimba(midiAHz(raiz + 12), 0.6), t0, 0.1, 0.25, 0.5);
	}
}

/** tension: colchón tipo cuerdas que sube y se abre + pulsos graves que se aceleran (120 BPM). */
function secTension(c: Ctx): void {
	const T = 60 / 120;
	const dur = c.dur;
	// colchón: La + Mi graves fijos, y una voz aguda que sube un semitono por compás
	nota(c, pad([midiAHz(33), midiAHz(45), midiAHz(52)], dur + 0.1, (t) => 250 + 2600 * (t / dur) ** 1.5, 0.8), 0, 0, 0.5, 0.5);
	const COMP = T * 4;
	for (let k = 0; k * COMP < dur; k++) {
		const largo = Math.min(COMP + 0.1, dur - k * COMP + 0.1);
		nota(c, pad([midiAHz(64 + k)], largo, (t) => 800 + 2000 * ((k * COMP + t) / dur), 0.15), k * COMP, 0.3, 0.22, 0.6);
	}
	// pulsos graves en corcheas que crecen; en la última mitad, en semicorcheas
	let t = 0;
	while (t < dur - 0.05) {
		const u = t / dur;
		nota(c, bajoStaccato(midiAHz(33), 0.12), t, 0, 0.35 + 0.45 * u, 0.1);
		if (u > 0.4) nota(c, clic(c.rng, 2800, 8, 0.006, 0.04), t, 0.3, 0.05 + 0.08 * u);
		t += u < 0.55 ? T / 2 : T / 4;
	}
}

/** susto: silencio y un golpe grave (con su cola). */
function secSusto(c: Ctx): void {
	const t0 = Math.min(0.12, c.dur * 0.1);
	const g = golpeGrave();
	mezclar(c.seco, g.l, t0, -1, 0.55 / Math.SQRT2); // golpeGrave ya es estéreo: canal por canal
	mezclar(c.seco, g.r, t0, 1, 0.55 / Math.SQRT2);
}

/** persecucion: persecución cómica a 150 BPM, bajo staccato, caja con redobles, xilófono corriendo. */
function secPersecucion(c: Ctx): void {
	const T = 60 / 150, COMP = T * 4;
	const prog = [Am, Dm, Am, E7];
	const nComp = Math.ceil(c.dur / COMP);
	const escala = [57, 59, 60, 62, 64, 65, 68, 69]; // La menor armónica
	for (let k = 0; k < nComp; k++) {
		const t0 = k * COMP;
		const [raiz, tonos] = prog[k % 4];
		// bajo staccato en corcheas: raíz-raíz-octava-raíz...
		for (let j = 0; j < 8; j++) {
			const m = raiz - 12 + (j % 4 === 2 ? 12 : j === 7 ? tonos[2] : 0);
			nota(c, bajoStaccato(midiAHz(m + 12), T * 0.4), t0 + j * T / 2, 0, j % 2 ? 0.38 : 0.48, 0.05);
		}
		// batería: bombo en 1 y 3, caja en 2 y 4, hats en corcheas
		for (let b = 0; b < 4; b++) {
			if (b % 2 === 0) nota(c, bombo(), t0 + b * T, 0, 0.55);
			else nota(c, caja(c.rng), t0 + b * T, 0.1, 0.32, 0.3);
		}
		for (let j = 0; j < 8; j++) nota(c, hat(c.rng), t0 + j * T / 2, -0.3, j % 2 ? 0.12 : 0.07);
		// redoble al final de cada 4 compases (fusas que crecen)
		if (k % 4 === 3) {
			for (let j = 0; j < 16; j++) nota(c, caja(c.rng), t0 + 3 * T + (j * T) / 16, 0.1, 0.1 + 0.25 * (j / 16), 0.3);
		}
		// xilófono: carrera de semicorcheas subiendo o bajando por la escala
		const sube = k % 2 === 0;
		for (let j = 0; j < 8; j++) {
			const idx = sube ? j : 7 - j;
			nota(c, xilofono(midiAHz(escala[idx] + 12), 0.16), t0 + (k % 4 === 3 ? 0 : 2 * T) + (j * T) / 4, 0.3, 0.18, 0.4);
		}
		// golpe de metales de caricatura al inicio de cada dos compases
		if (k % 2 === 0) for (const tn of tonos.slice(0, 3)) nota(c, pad([midiAHz(raiz + 12 + tn)], T * 0.45, () => 2200, 0.01), t0, 0, 0.18, 0.3);
	}
}

/** emotivo: acordes cálidos y suaves (72 BPM), arpegio de piano y colchón. */
function secEmotivo(c: Ctx): void {
	const T = 60 / 72, COMP = T * 4;
	const prog = [F, C, Am, G];
	const nComp = Math.ceil(c.dur / COMP);
	for (let k = 0; k < nComp; k++) {
		const t0 = k * COMP;
		if (!cabe(c, t0)) break;
		const [raiz, tonos] = prog[k % 4];
		const largo = Math.min(COMP + 0.3, c.dur - t0 + 0.2);
		nota(c, pad(tonos.map((tn) => midiAHz(raiz + 12 + tn)), largo, () => 1100, 0.6), t0, 0, 0.3, 0.6);
		nota(c, contrabajo(midiAHz(raiz - 12 + 12), T * 1.9, c.rng), t0, -0.1, 0.4, 0.15);
		nota(c, contrabajo(midiAHz(raiz + 7), T * 1.9, c.rng), t0 + 2 * T, -0.1, 0.3, 0.15);
		const arp = [0, 1, 2, 1, 2, 0, 1, 2];
		arp.forEach((ix, j) => {
			const m = raiz + 24 + tonos[ix] + (j === 4 ? 12 : 0);
			nota(c, pianoSuave(midiAHz(m), T * 1.2), t0 + j * T / 2, 0.25, 0.14, 0.6);
		});
	}
}

/** final: alto total y un botoncito (pizzicato + marimba en Do mayor). */
function secFinal(c: Ctx): void {
	const tb = c.sec.boton !== undefined ? c.sec.boton - c.sec.desde : Math.min(1.2, Math.max(0, c.dur - 1.0));
	nota(c, pizzicato(midiAHz(36), 0.5), tb, 0, 0.6, 0.2);
	for (const m of [60, 64, 67, 72]) nota(c, marimba(midiAHz(m + 12), 0.7), tb, (m - 66) / 14, 0.2, 0.5);
	nota(c, clic(c.rng, 1700, 7, 0.01, 0.05, 700), tb, 0.3, 0.2);
}

const RENDER: Record<Tipo, (c: Ctx) => void> = {
	intro: secIntro,
	misterio: secMisterio,
	tension: secTension,
	susto: secSusto,
	persecucion: secPersecucion,
	emotivo: secEmotivo,
	final: secFinal,
};

/** Ganancia por tipo (equilibra el nivel entre secciones; la mezcla final se lleva a -6 dBFS de pico). */
const GANANCIA: Record<Tipo, number> = {
	intro: 1.8, misterio: 1.35, tension: 0.42, susto: 1.0, persecucion: 0.8, emotivo: 0.85, final: 1.3,
};

function musica(secs: Seccion[]): { b: Estereo; rms: { id: string; tipo: Tipo; db: number }[] } {
	const DUR = Math.max(...secs.map((s) => s.hasta));
	const total = estereo(DUR);
	const envioTotal = estereo(DUR);
	const COLA = 0.6;
	secs.forEach((sec, k) => {
		const dur = sec.hasta - sec.desde;
		const sig = secs[k + 1];
		const pegado = sig && Math.abs(sig.desde - sec.hasta) < 1e-6;
		const c: Ctx = { dur, seco: estereo(dur + COLA), envio: estereo(dur + COLA), rng: prng(4000 + k * 97), sec, sigTipo: pegado ? sig.tipo : undefined };
		RENDER[sec.tipo](c);
		// corte de la sección: seco si viene un susto o el final; si no, cola corta de 0.25 s
		const seco = sec.tipo === 'susto' ? dur + COLA * 0.9 : c.sigTipo === 'susto' || c.sigTipo === 'final' ? dur : dur + 0.25;
		const salidaSeg = c.sigTipo === 'susto' || c.sigTipo === 'final' ? 0.03 : 0.25;
		const n = c.seco.l.length;
		const g = GANANCIA[sec.tipo];
		for (let i = 0; i < n; i++) {
			const t = i / SR;
			const env = g * Math.min(1, t / 0.02) * clamp01((seco - t) / salidaSeg);
			c.seco.l[i] *= env; c.seco.r[i] *= env;
			c.envio.l[i] *= env; c.envio.r[i] *= env;
		}
		mezclar(total, c.seco.l, sec.desde, -1, 1 / Math.SQRT2);
		mezclar(total, c.seco.r, sec.desde, 1, 1 / Math.SQRT2);
		mezclar(envioTotal, c.envio.l, sec.desde, -1, 1 / Math.SQRT2);
		mezclar(envioTotal, c.envio.r, sec.desde, 1, 1 / Math.SQRT2);
	});
	const rv = reverb(envioTotal, 0.2);
	for (let i = 0; i < total.l.length; i++) {
		total.l[i] += rv.l[i];
		total.r[i] += rv.r[i];
	}
	normalizar(total, -6);
	fundidos(total, 0.01, 0.3);
	const rms = secs.map((s) => {
		const i0 = muestras(s.desde), i1 = Math.min(total.l.length, muestras(s.hasta));
		let acc = 0;
		for (let i = i0; i < i1; i++) acc += (total.l[i] ** 2 + total.r[i] ** 2) / 2;
		return { id: s.id, tipo: s.tipo, db: 10 * Math.log10(acc / Math.max(1, i1 - i0) + 1e-12) };
	});
	return { b: total, rms };
}

// ---------- principal ----------

const args = process.argv.slice(2);
const iSec = args.indexOf('--secciones');
if (iSec >= 0 && !args[iSec + 1]) salirConError('Falta el valor de --secciones; pasa una ruta a un JSON o el arreglo entre comillas.');
const secciones = iSec >= 0 ? leerSecciones(args[iSec + 1]) : SECCIONES_DEMO;
const soloMusica = args.includes('--solo-musica');
const soloSfx = args.includes('--solo-sfx');

fs.mkdirSync(SALIDA, { recursive: true });
if (!soloMusica) {
	guardarSfx('whoosh.wav', whoosh());
	guardarSfx('swoosh-corto.wav', swooshCorto());
	guardarSfx('pop.wav', pop());
	guardarSfx('boing.wav', boing());
	guardarSfx('puerta-chirrido.wav', puertaChirrido());
	guardarSfx('pasos.wav', pasos());
	guardarSfx('pasos-correr.wav', pasosCorrer());
	guardarSfx('riser.wav', riser(), 0.002, 0.015);
	guardarSfx('golpe-grave.wav', golpeGrave(), 0.001, 0.2);
	guardarSfx('record-scratch.wav', recordScratch());
	guardarSfx('risitas.wav', risitas());
	guardarSfx('grillos.wav', grillos(), 0.12, 0.25);
	guardarSfx('agua-regadera.wav', aguaRegadera());
	guardarSfx('abrigo.wav', abrigo());
	guardarSfx('maullido.wav', maullido());
	guardarSfx('ding.wav', ding());
}
if (!soloSfx) {
	const { b, rms } = musica(secciones);
	escribirWav('musica-vecino.wav', b);
	for (const r of rms) console.log(`  ${r.id.padEnd(20)} ${r.tipo.padEnd(12)} RMS ${r.db.toFixed(1)} dBFS`);
	if (iSec < 0) console.log('  (demo: secciones por defecto; usa --secciones para seguir la narración)');
}
console.log(`Listo: ${SALIDA}`);
