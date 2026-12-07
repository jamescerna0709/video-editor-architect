// Capas 2D del reel "El vecino del 4B", calcadas del reel de referencia que eligió el creador
// (referencias/estilos/finanzas-3d/DgnUHfCx-Le): subtítulo de UNA palabra en amarillo lima con contorno negro
// grueso, rótulos de "DÍA 1/2/3", destello para cortes duros, temblor de cámara, viñeta y máscara de binoculares.
// Todo es determinista: depende solo de useCurrentFrame() y los tiempos van en SEGUNDOS absolutos de la composición.
// Las coordenadas son de un lienzo 1080×1920; cada capa se escala sola al ancho real del video (1080 o 1440).
import React, {useId} from 'react';
import {AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {cargarFuentesAlcanza} from '../alcanza/telefono';

// Baloo 2 ExtraBold (OFL-1.1, biblioteca/fuentes/baloo-2, registrada en biblioteca/LICENCIAS.md).
if (typeof document !== 'undefined') cargarFuentesAlcanza();

/** Redonda y pesada como la de la referencia; si Baloo 2 no carga, Nunito y luego sans del sistema. */
export const FUENTE_VECINO = "'Baloo 2', Nunito, 'DejaVu Sans', sans-serif";
/** Amarillo lima muestreado del subtítulo de la referencia (cuadro r20: ~rgb(228,252,44)). */
export const AMARILLO = '#e6fd2e';
export const TINTA = '#0d0d0d';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

const useSegundos = () => {
	const frame = useCurrentFrame();
	const {fps} = useVideoConfig();
	return {t: frame / fps, frame, fps};
};

/** Lienzo de 1080×1920 escalado al ancho real. */
const Lienzo: React.FC<{children: React.ReactNode}> = ({children}) => {
	const {width} = useVideoConfig();
	const s = width / 1080;
	return (
		<AbsoluteFill style={{pointerEvents: 'none'}}>
			<div style={{position: 'absolute', left: 0, top: 0, width: 1080, height: 1920, transform: `scale(${s})`, transformOrigin: '0 0'}}>
				{children}
			</div>
		</AbsoluteFill>
	);
};

/** Contorno redondo con sombras en anillos (más limpio que text-stroke en letras pesadas: sin picos en las esquinas). */
const contorno = (r: number, color: string, pasos = 24) => {
	const partes: string[] = [];
	for (const rr of [r, r * 0.66, r * 0.33]) {
		for (let a = 0; a < pasos; a++) {
			const ang = (a / pasos) * Math.PI * 2;
			partes.push(`${(Math.cos(ang) * rr).toFixed(2)}px ${(Math.sin(ang) * rr).toFixed(2)}px 0 ${color}`);
		}
	}
	return partes;
};

// ---------- 1. Subtítulo amarillo de una palabra ----------
export type PalabraVecino = {i: number; mostrar: string; inicio: number; fin: number; escena: string};

/** Quita puntuación de pausa (comas, puntos, puntos suspensivos, comillas); deja ¡! ¿? y respeta mayúsculas. */
export const limpiarPalabra = (s: string) =>
	s
		.trim()
		.replace(/^[.,;:…"“”«»'()\-–—]+/u, '')
		.replace(/[.,;:…"“”«»'()\-–—]+$/u, '')
		.replace(/[.,;:…]+(?=[!?])/u, '');

const HUECO_GRANDE = 0.5;
const TAM_SUB = 122;
const ANCHO_MAX_SUB = 960;

export const SubtituloAmarillo: React.FC<{palabras: PalabraVecino[]; ocultarEn?: [number, number][]}> = ({palabras, ocultarEn = []}) => {
	const {t, frame, fps} = useSegundos();
	if (ocultarEn.some(([a, b]) => t >= a && t < b)) return null;
	const orden = [...palabras].sort((a, b) => a.inicio - b.inicio);
	let k = -1;
	for (let j = 0; j < orden.length; j++) {
		if (orden[j].inicio <= t) k = j;
		else break;
	}
	if (k < 0) return null;
	const p = orden[k];
	const sig = orden[k + 1];
	const fin = sig && sig.inicio - p.fin <= HUECO_GRANDE ? sig.inicio : p.fin + 0.2;
	if (t >= fin) return null;
	const texto = limpiarPalabra(p.mostrar);
	if (!texto) return null;
	// palabras largas: se achica para que quepa en ~960 px (Baloo 2 ExtraBold ≈ 0.56 em por letra)
	const tam = Math.min(TAM_SUB, ANCHO_MAX_SUB / (Array.from(texto).length * 0.56));
	// pop chiquito por palabra: 0.82 → 1.06 → 1 en ~4 cuadros
	const f = frame - Math.round(p.inicio * fps);
	const escala = interpolate(f, [0, 2, 4], [0.82, 1.06, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.quad)});
	const sombras = [...contorno(9, TINTA), `2px 6px 0 ${TINTA}`, "3px 9px 5px rgba(0,0,0,0.35)"];
	return (
		<Lienzo>
			<div
				style={{
					position: 'absolute',
					left: 0,
					width: 1080,
					top: 1920 * 0.604,
					display: 'flex',
					justifyContent: 'center',
					transform: `translateY(-50%) scale(${escala})`,
				}}
			>
				<span
					style={{
						fontFamily: FUENTE_VECINO,
						fontWeight: 800,
						fontSize: tam,
						lineHeight: 1,
						color: AMARILLO,
						letterSpacing: 0.5,
						textShadow: sombras.join(', '),
						whiteSpace: 'nowrap',
						paddingTop: tam * 0.12, // Baloo trae ascendente alto: centra el ojo de la letra
					}}
				>
					{texto}
				</span>
			</div>
		</Lienzo>
	);
};

// ---------- 2. Rótulo "DÍA 1" ----------
/** Título blanco sobre una cinta oscura inclinada, que entra de golpe (escala 1.9 → 1) y sale rápido. */
export const Rotulo: React.FC<{desde: number; hasta: number; texto: string; y?: number}> = ({desde, hasta, texto, y = 330}) => {
	const {t, frame, fps} = useSegundos();
	if (t < desde || t >= hasta) return null;
	const f = frame - Math.round(desde * fps);
	const golpe = spring({frame: f, fps, config: {damping: 14, stiffness: 320, mass: 0.6}});
	const escala = interpolate(golpe, [0, 1], [1.9, 1]);
	const giro = interpolate(golpe, [0, 1], [-11, -3.5]);
	const sale = clamp01((hasta - t) / 0.15);
	const opacidad = clamp01(f / 2 + 0.34) * sale;
	// borde rasgado de la cinta (zigzag fijo en los extremos)
	const dientes = (x0: number, dir: 1 | -1) =>
		Array.from({length: 7}, (_, i) => `${x0 + dir * (i % 2 ? 2.2 : 0)}% ${(i / 6) * 100}%`);
	const clip = `polygon(${[...dientes(0, 1), ...dientes(100, -1).reverse()].join(', ')})`;
	return (
		<Lienzo>
			<div
				style={{
					position: 'absolute',
					left: 0,
					width: 1080,
					top: y,
					display: 'flex',
					justifyContent: 'center',
					opacity: opacidad,
					transform: `translateY(-50%) rotate(${giro}deg) scale(${escala * (0.85 + 0.15 * sale)})`,
				}}
			>
				<div style={{filter: 'drop-shadow(0 10px 0 rgba(0,0,0,0.35))'}}>
					<div
						style={{
							clipPath: clip,
							background: 'linear-gradient(180deg, #2a2a2e 0%, #141416 100%)',
							padding: '14px 70px 6px',
						}}
					>
						<span
							style={{
								fontFamily: FUENTE_VECINO,
								fontWeight: 800,
								fontSize: 104,
								lineHeight: 1.05,
								color: '#ffffff',
								letterSpacing: 6,
								textTransform: 'uppercase',
								whiteSpace: 'nowrap',
								textShadow: '0 5px 0 rgba(0,0,0,0.5)',
							}}
						>
							{texto}
						</span>
					</div>
				</div>
			</div>
		</Lienzo>
	);
};

// ---------- 3. Destello y temblor ----------
/** Destello blanco de 3 cuadros para cortes duros (opacidad 1 → 0.6 → 0.25). */
export const Flash: React.FC<{en: number}> = ({en}) => {
	const {frame, fps} = useSegundos();
	const f = frame - Math.round(en * fps);
	if (f < 0 || f > 2) return null;
	return <AbsoluteFill style={{background: '#fff', opacity: [1, 0.6, 0.25][f], pointerEvents: 'none'}} />;
};

/**
 * Temblor de cámara: transform CSS para el instante `t` (s) con sacudidas que empiezan en cada `golpes[i]` (s).
 * Cada golpe dura ~0.35 s y decae exponencial; los desplazamientos van en px del lienzo de 1080 (usa `escala`
 * si lo aplicas a un contenedor de otro ancho). Sin golpe activo devuelve 'none'.
 */
export function temblor(t: number, golpes: number[], escala = 1): string {
	let x = 0, y = 0, r = 0;
	for (const g of golpes) {
		const d = t - g;
		if (d < 0 || d > 0.4) continue;
		const a = 22 * Math.exp(-d / 0.09) * escala;
		x += a * Math.sin(d * 91 + g * 3.1);
		y += a * 0.8 * Math.cos(d * 127 + g * 1.7);
		r += (a / escala) * 0.06 * Math.sin(d * 73 + g);
	}
	if (x === 0 && y === 0 && r === 0) return 'none';
	return `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${r.toFixed(3)}deg) scale(${(1 + Math.abs(r) * 0.01 + 0.02).toFixed(4)})`;
}

// ---------- 4. Viñeta ----------
export const Viñeta: React.FC<{fuerza?: number}> = ({fuerza = 0.42}) => (
	<AbsoluteFill
		style={{
			pointerEvents: 'none',
			background: `radial-gradient(ellipse 75% 62% at 50% 48%, rgba(0,0,0,0) 55%, rgba(0,0,0,${fuerza * 0.55}) 80%, rgba(0,0,0,${fuerza}) 100%)`,
		}}
	/>
);

// ---------- 5. Binoculares ----------
/** Punto de vista con binoculares: negro con dos círculos recortados (bordes suaves), vaivén leve y entrada rápida. */
export const Binoculares2D: React.FC<{desde: number; hasta: number}> = ({desde, hasta}) => {
	const {t} = useSegundos();
	const id = useId().replace(/:/g, '');
	if (t < desde || t >= hasta) return null;
	const entra = Easing.out(Easing.cubic)(clamp01((t - desde) / 0.25));
	const sale = clamp01((hasta - t) / 0.12);
	const dx = 16 * Math.sin(t * 1.35) + 5 * Math.sin(t * 3.1);
	const dy = 9 * Math.sin(t * 0.95 + 1) + 3 * Math.sin(t * 2.7);
	const r = 300 + 40 * entra; // los lentes se abren al entrar
	const cy = 900 + dy;
	const cx1 = 540 - 255 + dx, cx2 = 540 + 255 + dx;
	return (
		<Lienzo>
			<svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{position: 'absolute', inset: 0, opacity: sale}}>
				<defs>
					<filter id={`suave-${id}`} x="-20%" y="-20%" width="140%" height="140%">
						<feGaussianBlur stdDeviation="9" />
					</filter>
					<mask id={`lentes-${id}`} maskUnits="userSpaceOnUse" x="0" y="0" width="1080" height="1920">
						<rect x="0" y="0" width="1080" height="1920" fill="#fff" />
						<g filter={`url(#suave-${id})`}>
							<circle cx={cx1} cy={cy} r={r} fill="#000" />
							<circle cx={cx2} cy={cy} r={r} fill="#000" />
						</g>
					</mask>
				</defs>
				<rect x="0" y="0" width="1080" height="1920" fill="#050505" mask={`url(#lentes-${id})`} />
			</svg>
		</Lienzo>
	);
};
