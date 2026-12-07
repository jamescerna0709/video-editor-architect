// Reel "El vecino del 4B": historia original con el formato de la referencia del creador (Instagram DgnUHfCx-Le):
// personajes de bloque, cortes rápidos (~30 tomas en 65 s), diálogos entre varios personajes y subtítulo amarillo
// de una palabra. Todo se amarra a la narración (proyectos/2026-12-07-vecino/voz/narracion.json), que sale de
// herramientas/borradores/voces-reparto.ts (voces con Piper) + voz-finanzas.ts --audio. Si se graban voces
// reales, se alinean igual y el video se reacomoda.
import {Audio} from '@remotion/media';
import {ThreeCanvas} from '@remotion/three';
import {useThree} from '@react-three/fiber';
import {useLayoutEffect} from 'react';
import {AbsoluteFill, Easing, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import * as THREE from 'three';
import {tiempos, type Narracion, type Tiempos} from './FinanzasNarrado';
import {Binoculares2D, Flash, Rotulo, SubtituloAmarillo, temblor, Viñeta} from './vecino/capas';
import {ALTURA_CARA, Bloque} from './vecino/personajes';
import {
	Azotea,
	BALCON_4B,
	BolsaPan,
	CajaJugo,
	CENTRO_DEPTO,
	Departamento,
	EdificioExterior,
	Escalera,
	Luces,
	Pasillo,
	PROTA_EN_VENTANA,
	TRAMOS,
	VENTANA_PROTA,
} from './vecino/sets';

export const FPS_VECINO = 30;
const SONIDOS = 'p/2026-12-07-vecino/sonidos';
export const RUTA_NARRACION_VECINO = 'p/2026-12-07-vecino/voz/narracion.json';
export type PropsVecino = {narracion: Narracion | null};

type V3 = [number, number, number];
const fijo = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
const tramo = (t: number, a: number, b: number, de: number, a2: number, easing = Easing.inOut(Easing.cubic)) =>
	b <= a ? (t >= b ? a2 : de) : interpolate(t, [a, b], [de, a2], {...fijo, easing});
const mezcla = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const suma = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

// puntos de referencia
const CARA_VECINO = suma(BALCON_4B, [0, ALTURA_CARA.VECINO, 0]);
const CARA_PROTA_VENTANA = suma(PROTA_EN_VENTANA, [0, ALTURA_CARA.PROTA, 0]);
const PROTA_DEPTO: V3 = [1.7, 0, 2.2];
const VECINO_DEPTO: V3 = [-0.6, 0, -0.4];
const PROTA_AZOTEA: V3 = [0, 0, 0.6];
const NINOS_AZOTEA: V3[] = [
	[-0.75, 0, 3.6],
	[0, 0, 3.75],
	[0.75, 0, 3.6],
];

/** punto a lo largo de las escaleras (u = 0 abajo, 1 arriba) */
const enEscalera = (u: number): V3 => {
	const sube = [...TRAMOS].reverse();
	const x = Math.max(0, Math.min(1, u)) * (sube.length - 1);
	const i = Math.min(sube.length - 2, Math.floor(x));
	return mezcla(sube[i], sube[i + 1], x - i);
};

// ---------- tomas ----------
type SetId = 'ext-dia' | 'ext-noche' | 'pasillo' | 'depto' | 'escalera' | 'azotea';
type Toma = {desde: number; hasta: number; set: SetId; de: V3; a: V3; mira: V3; fov?: number; dura?: number; elenco: (t: number) => React.ReactNode};

const tomas = (T: Tiempos): Toma[] => {
	const {en, esc, finDe} = T;
	const habla = (t: number, id: string) => t >= esc(id).inicio && t <= esc(id).fin;
	const vecinoBalcon = (t: number, extra: Partial<React.ComponentProps<typeof Bloque>> = {}) => (
		<Bloque rol="VECINO" position={BALCON_4B} rotationY={0} cara="sonrisaFija" habla={habla(t, 'saludo') || habla(t, 'risa')} {...extra} />
	);
	const protaVentana = (t: number, extra: Partial<React.ComponentProps<typeof Bloque>> = {}) => (
		<Bloque rol="PROTA" position={PROTA_EN_VENTANA} rotationY={Math.PI} habla={habla(t, 'edificio') || habla(t, 'raro') || habla(t, 'hora') || habla(t, 'dias')} {...extra} />
	);
	const compras = (
		<>
			<BolsaPan position={suma(BALCON_4B, [0.7, 0, 0.3])} rotationY={-0.4} escala={1.6} />
			{[0, 1, 2, 3, 4, 5].map((k) => (
				<CajaJugo key={k} position={suma(BALCON_4B, [-0.75 + (k % 3) * 0.13, Math.floor(k / 3) * 0.15, 0.35])} sabor={(['naranja', 'uva', 'manzana'] as const)[k % 3]} escala={1.5} />
			))}
		</>
	);

	const lista: Omit<Toma, 'hasta'>[] = [
		// "Este es mi edificio": plano general que sube
		{desde: 0, set: 'ext-dia', de: [4, 1.6, 15.8], a: [3.2, 3.6, 14.5], mira: [-1.2, 7.2, 0], dura: 2, elenco: (t) => vecinoBalcon(t)},
		// "Y este es mi vecino del 4B"
		{desde: en('edificio', 'y'), set: 'ext-dia', de: suma(CARA_VECINO, [0.9, -0.4, 4.2]), a: suma(CARA_VECINO, [0.7, -0.35, 3.4]), mira: suma(CARA_VECINO, [0, -0.35, 0]), elenco: (t) => vecinoBalcon(t)},
		// "El tipo más raro que conozco": el narrador en su ventana
		{desde: en('edificio', 'el'), set: 'ext-dia', de: suma(CARA_PROTA_VENTANA, [0.35, 0.05, -2.4]), a: suma(CARA_PROTA_VENTANA, [0.3, 0.03, -2.0]), mira: suma(CARA_PROTA_VENTANA, [0, -0.05, 0]), elenco: (t) => protaVentana(t, {cara: 'sospecha'})},
		// "Nunca parpadea": primerísimo plano
		{desde: en('raro', 'nunca'), set: 'ext-dia', de: suma(CARA_VECINO, [0, 0.02, 1.3]), a: suma(CARA_VECINO, [0, 0.01, 0.95]), mira: CARA_VECINO, dura: 1.3, elenco: (t) => vecinoBalcon(t)},
		// "Riega sus plantas a las tres de la mañana": de noche con la regadera
		{desde: en('raro', 'riega'), set: 'ext-noche', de: suma(CARA_VECINO, [1.6, -0.5, 4.0]), a: suma(CARA_VECINO, [1.3, -0.5, 3.3]), mira: suma(CARA_VECINO, [0, -0.7, 0]), elenco: (t) => vecinoBalcon(t, {brazos: 'regadera'})},
		// "Y siempre, siempre, lleva el mismo abrigo"
		{desde: en('raro', 'y'), set: 'ext-noche', de: suma(BALCON_4B, [-0.8, 1.0, 3.6]), a: suma(BALCON_4B, [-0.6, 0.9, 2.9]), mira: suma(BALCON_4B, [0, 0.9, 0]), elenco: (t) => vecinoBalcon(t)},
		// "Buenas noches, vecino": nos habla a nosotros (al narrador)
		{desde: esc('saludo').inicio, set: 'ext-noche', de: suma(CARA_VECINO, [0, -0.1, 2.0]), a: suma(CARA_VECINO, [0, -0.1, 1.6]), mira: suma(CARA_VECINO, [0, -0.15, 0]), elenco: (t) => vecinoBalcon(t, {brazos: 'regadera'})},
		// "Son las tres de la mañana"
		{desde: esc('hora').inicio, set: 'ext-noche', de: suma(CARA_PROTA_VENTANA, [-0.3, 0.05, -2.2]), a: suma(CARA_PROTA_VENTANA, [-0.25, 0.03, -1.9]), mira: CARA_PROTA_VENTANA, elenco: (t) => protaVentana(t, {cara: 'enojado'})},
		// "Así que decidí investigar": binoculares
		{desde: en('hora', 'así'), set: 'ext-noche', de: suma(CARA_PROTA_VENTANA, [0.4, 0.1, -2.0]), a: suma(CARA_PROTA_VENTANA, [0.3, 0.08, -1.7]), mira: CARA_PROTA_VENTANA, elenco: (t) => protaVentana(t, {cara: 'sospecha', brazos: 'binoculares'})},
		// "Día uno: compra doce panes y treinta jugos": vista por los binoculares
		{desde: esc('dias').inicio, set: 'ext-dia', de: VENTANA_PROTA, a: VENTANA_PROTA, mira: suma(BALCON_4B, [0, 1.1, 0]), fov: 22, elenco: (t) => (<>{vecinoBalcon(t)}{compras}</>)},
		// "Día dos: se ríe solo"
		{desde: en('dias', 'día', 2), set: 'ext-dia', de: suma(CARA_VECINO, [-0.6, -0.2, 2.4]), a: suma(CARA_VECINO, [-0.5, -0.2, 2.0]), mira: suma(CARA_VECINO, [0, -0.2, 0]), elenco: (t) => vecinoBalcon(t, {cara: 'feliz'})},
		// "Jajaja... jejeje... jijiji": tres cortes, tres ángulos
		{desde: en('risa', 'jajaja'), set: 'ext-dia', de: suma(CARA_VECINO, [0.8, 0.1, 1.4]), a: suma(CARA_VECINO, [0.75, 0.1, 1.3]), mira: CARA_VECINO, elenco: (t) => vecinoBalcon(t, {cara: 'feliz'})},
		{desde: en('risa', 'jejeje'), set: 'ext-dia', de: suma(CARA_VECINO, [-0.8, -0.3, 1.4]), a: suma(CARA_VECINO, [-0.75, -0.3, 1.3]), mira: CARA_VECINO, elenco: (t) => vecinoBalcon(t, {cara: 'grito'})},
		{desde: en('risa', 'jijiji'), set: 'ext-dia', de: suma(CARA_VECINO, [0, 0.5, 1.2]), a: suma(CARA_VECINO, [0, 0.45, 1.05]), mira: CARA_VECINO, elenco: (t) => vecinoBalcon(t, {cara: 'presumido'})},
		// "Día tres: dejó la puerta abierta": el pasillo
		{desde: esc('puerta').inicio, set: 'pasillo', de: [0.6, 1.6, 5.6], a: [0.4, 1.6, 5.0], mira: [0, 1.45, -1.5], elenco: (t) => (
			<Bloque rol="PROTA" position={[tramo(t, esc('puerta').inicio, en('puerta', 'ok'), 3.0, 0.9, Easing.linear), 0, -0.55]} rotationY={-Math.PI / 2} caminando={t < en('puerta', 'ok')} cara="sospecha" />
		)},
		// "Ok... solo voy a mirar un poquito"
		{desde: en('puerta', 'ok'), set: 'pasillo', de: [-0.75, 1.55, 0.7], a: [-0.55, 1.52, 0.45], mira: [0.9, 1.42, -0.55], elenco: (t) => (
			<Bloque rol="PROTA" position={[0.9, 0, -0.55]} rotationY={-Math.PI / 2 + 0.6} cara="sospecha" habla={habla(t, 'puerta')} mirar={0.6} />
		)},
		// "¡Oye! ¡Te dije que cerraras la puerta!": susto en el departamento
		{desde: esc('grito').inicio, set: 'depto', de: suma(PROTA_DEPTO, [0.25, ALTURA_CARA.PROTA + 0.05, 2.2]), a: suma(PROTA_DEPTO, [0.2, ALTURA_CARA.PROTA + 0.03, 1.85]), mira: suma(PROTA_DEPTO, [0, ALTURA_CARA.PROTA - 0.05, 0]), dura: 0.6, elenco: () => (
			<>
				<Bloque rol="PROTA" position={PROTA_DEPTO} rotationY={0.25} cara="miedo" brazos="cabeza" />
				<Bloque rol="VECINO" position={VECINO_DEPTO} rotationY={0.6} cara="enojado" />
			</>
		)},
		{desde: en('grito', 'te'), set: 'depto', de: suma(VECINO_DEPTO, [0.9, 1.6, 2.6]), a: suma(VECINO_DEPTO, [0.8, 1.55, 2.2]), mira: suma(VECINO_DEPTO, [0, 1.5, 0]), elenco: (t) => (
			<Bloque rol="VECINO" position={VECINO_DEPTO} rotationY={0.35} cara="enojado" habla={habla(t, 'grito')} mirar={-0.8} parpadea />
		)},
		// "¿Quién dijo eso?"
		{desde: esc('quien').inicio, set: 'depto', de: suma(PROTA_DEPTO, [-0.6, ALTURA_CARA.PROTA + 0.05, 2.0]), a: suma(PROTA_DEPTO, [-0.5, ALTURA_CARA.PROTA + 0.03, 1.7]), mira: suma(PROTA_DEPTO, [0, ALTURA_CARA.PROTA - 0.05, 0]), elenco: (t) => (
			<Bloque rol="PROTA" position={PROTA_DEPTO} rotationY={-0.6} cara="sorpresa" habla={habla(t, 'quien')} mirar={-0.7} />
		)},
		// "Eh... somos un adulto. Un adulto normal."
		{desde: esc('excusa').inicio, set: 'depto', de: suma(VECINO_DEPTO, [0.3, ALTURA_CARA.VECINO, 1.9]), a: suma(VECINO_DEPTO, [0.25, ALTURA_CARA.VECINO, 1.45]), mira: suma(VECINO_DEPTO, [0, ALTURA_CARA.VECINO - 0.05, 0]), dura: 3.5, elenco: (t) => (
			<Bloque rol="VECINO" position={VECINO_DEPTO} rotationY={0.45} cara="sonrisaFija" habla={habla(t, 'excusa')} />
		)},
		// "Con trabajo."
		{desde: en('excusa', 'con'), set: 'depto', de: [0.6, 2.6, 6.8], a: [0.5, 2.5, 6.2], mira: [0.2, 1.1, 0], elenco: (t) => (
			<>
				<Bloque rol="VECINO" position={VECINO_DEPTO} rotationY={0.45} cara="sonrisaFija" habla={habla(t, 'excusa')} />
				<Bloque rol="PROTA" position={PROTA_DEPTO} rotationY={-0.9} cara="sospecha" />
			</>
		)},
		// "¡Son tres niños en un abrigo!": se abre el abrigo
		{desde: esc('revela').inicio - 0.35, set: 'depto', de: suma(VECINO_DEPTO, [0.5, 1.2, 3.4]), a: suma(VECINO_DEPTO, [0.45, 1.15, 3.0]), mira: suma(VECINO_DEPTO, [0, 1.05, 0]), dura: 1, elenco: (t) => (
			<Bloque rol="VECINO" position={VECINO_DEPTO} rotationY={0.3} cara="miedo" abrigoAbierto={tramo(t, esc('revela').inicio - 0.3, esc('revela').inicio + 0.15, 0, 1, Easing.out(Easing.back(1.4)))} />
		)},
		{desde: en('revela', 'en'), set: 'depto', de: suma(PROTA_DEPTO, [-0.4, ALTURA_CARA.PROTA + 0.05, 1.9]), a: suma(PROTA_DEPTO, [-0.35, ALTURA_CARA.PROTA + 0.03, 1.6]), mira: suma(PROTA_DEPTO, [0, ALTURA_CARA.PROTA, 0]), dura: 0.5, elenco: (t) => (
			<Bloque rol="PROTA" position={PROTA_DEPTO} rotationY={-0.5} cara="grito" brazos="senala" habla={habla(t, 'revela')} />
		)},
		// "¡Plan B! ¡Corran!": salen corriendo los tres
		{desde: esc('huida').inicio, set: 'depto', de: [0.6, 1.5, 6.2], a: [0.5, 1.4, 5.6], mira: [-0.9, 0.8, 0.6], elenco: (t) => (
			<>
				{(['NINO1', 'NINO2', 'NINO3'] as const).map((r, k) => (
					<Bloque key={r} rol={r} position={[tramo(t, esc('huida').inicio + k * 0.12, esc('persecucion').inicio + 0.2, 0.2 + k * 0.55, -3.8 + k * 0.55, Easing.in(Easing.sin)), 0, 0.5 + k * 0.4]} rotationY={-Math.PI / 2} corriendo cara={k === 0 ? 'grito' : 'miedo'} habla={k === 0 && habla(t, 'huida')} fase={k * 7} />
				))}
				<Bloque rol="PROTA" position={PROTA_DEPTO} rotationY={-0.4} cara="sorpresa" />
			</>
		)},
		// "Los perseguí por todo el edificio": escaleras desde arriba
		{desde: esc('persecucion').inicio, set: 'escalera', de: [0.15, 21, 1.2], a: [0.15, 19, 1.0], mira: [0, 0, -0.3], elenco: (t) => {
			const u = tramo(t, esc('persecucion').inicio - 0.3, esc('persecucion').fin + 0.4, 0, 1, Easing.linear);
			return (
				<>
					{(['NINO1', 'NINO2', 'NINO3'] as const).map((r, k) => (
						<Bloque key={r} rol={r} position={enEscalera(u + 0.22 - k * 0.04)} corriendo fase={k * 5} cara="miedo" />
					))}
					<Bloque rol="PROTA" position={enEscalera(u)} corriendo cara="enojado" />
				</>
			);
		}},
		// "...hasta la azotea"
		{desde: en('persecucion', 'hasta'), set: 'azotea', de: [1.8, 6.5, 13], a: [1.6, 5.8, 11.5], mira: [-0.5, 0.2, -1.5], elenco: () => (
			<>
				{(['NINO1', 'NINO2', 'NINO3'] as const).map((r, k) => (
					<Bloque key={r} rol={r} position={NINOS_AZOTEA[k]} rotationY={Math.PI} cara="miedo" fase={k * 3} />
				))}
				<Bloque rol="PROTA" position={PROTA_AZOTEA} rotationY={0} cara="enojado" brazos="jarra" />
			</>
		)},
		// "Por favor, no le digas a nadie"
		{desde: esc('ruego').inicio, set: 'azotea', de: [0.3, 1.25, 1.2], a: [0.25, 1.2, 1.55], mira: [0, 0.9, 3.7], elenco: (t) => (
			<>
				{(['NINO1', 'NINO2', 'NINO3'] as const).map((r, k) => (
					<Bloque key={r} rol={r} position={NINOS_AZOTEA[k]} rotationY={Math.PI} cara={k === 1 ? 'triste' : 'miedo'} brazos="ruego" habla={k === 1 && habla(t, 'ruego')} fase={k * 3} />
				))}
			</>
		)},
		// "Solo queríamos vivir solos y cenar cereal"
		{desde: en('ruego', 'solo'), set: 'azotea', de: suma(NINOS_AZOTEA[1], [0.15, 0.95, -1.4]), a: suma(NINOS_AZOTEA[1], [0.12, 0.94, -1.1]), mira: suma(NINOS_AZOTEA[1], [0, ALTURA_CARA.NINO2, 0]), elenco: (t) => (
			<>
				{(['NINO1', 'NINO2', 'NINO3'] as const).map((r, k) => (
					<Bloque key={r} rol={r} position={NINOS_AZOTEA[k]} rotationY={Math.PI} cara={k === 1 ? 'triste' : 'miedo'} brazos="ruego" habla={k === 1 && habla(t, 'ruego')} fase={k * 3} />
				))}
			</>
		)},
		// "Tranquilos. Su secreto está a salvo conmigo."
		{desde: esc('secreto').inicio, set: 'azotea', de: suma(PROTA_AZOTEA, [0.3, ALTURA_CARA.PROTA + 0.05, 2.6]), a: suma(PROTA_AZOTEA, [0.25, ALTURA_CARA.PROTA + 0.03, 2.2]), mira: suma(PROTA_AZOTEA, [0, ALTURA_CARA.PROTA - 0.05, 0]), elenco: (t) => (
			<Bloque rol="PROTA" position={PROTA_AZOTEA} rotationY={0} cara="feliz" habla={habla(t, 'secreto')} />
		)},
		// "Porque yo también tengo uno.": acercamiento lento
		{desde: en('secreto', 'porque'), set: 'azotea', de: suma(PROTA_AZOTEA, [0, ALTURA_CARA.PROTA + 0.03, 2.1]), a: suma(PROTA_AZOTEA, [0, ALTURA_CARA.PROTA + 0.02, 1.65]), mira: suma(PROTA_AZOTEA, [0, ALTURA_CARA.PROTA, 0]), dura: 1.6, elenco: (t) => (
			<Bloque rol="PROTA" position={PROTA_AZOTEA} rotationY={0} cara="presumido" habla={habla(t, 'secreto')} />
		)},
		// "Miau.": se abre el abrigo del narrador
		{desde: finDe('secreto', 'uno') + 0.1, set: 'azotea', de: suma(PROTA_AZOTEA, [0.2, 1.3, 4.8]), a: suma(PROTA_AZOTEA, [0.15, 1.25, 4.2]), mira: suma(PROTA_AZOTEA, [0, 1.1, 0]), dura: 1, elenco: (t) => (
			<>
				<Bloque rol="PROTA" position={PROTA_AZOTEA} rotationY={0} cara="feliz" abrigoAbierto={tramo(t, finDe('secreto', 'uno') + 0.15, esc('giro').inicio, 0, 1, Easing.out(Easing.back(1.3)))} />
			</>
		)},
	];
	return lista.map((x, i) => ({...x, hasta: i + 1 < lista.length ? lista[i + 1].desde : Infinity}));
};
const tomaEn = (lista: Toma[], t: number) => lista.find((x) => t >= x.desde && t < x.hasta) ?? lista[lista.length - 1];

const Camara: React.FC<{toma: Toma; t: number}> = ({toma, t}) => {
	const {camera} = useThree();
	const dura = Math.min(toma.dura ?? 1.8, (toma.hasta - toma.desde) * 0.9);
	const pos = mezcla(toma.de, toma.a, tramo(t, toma.desde, toma.desde + dura, 0, 1, Easing.out(Easing.cubic)));
	useLayoutEffect(() => {
		const cam = camera as THREE.PerspectiveCamera;
		cam.fov = toma.fov ?? 42;
		cam.position.set(...pos);
		cam.lookAt(new THREE.Vector3(...toma.mira));
		cam.updateProjectionMatrix();
	});
	return null;
};

const Mundo: React.FC<{lista: Toma[]}> = ({lista}) => {
	const frame = useCurrentFrame();
	const t = frame / FPS_VECINO;
	const toma = tomaEn(lista, t);
	return (
		<>
			<Camara toma={toma} t={t} />
			{toma.set === 'ext-dia' && (<><Luces preset="dia" centro={[-1, 6, 6]} alcance={22} /><EdificioExterior noche={0} /></>)}
			{toma.set === 'ext-noche' && (<><Luces preset="noche" centro={[-1, 6, 6]} alcance={22} /><EdificioExterior noche={1} /></>)}
			{toma.set === 'pasillo' && (<><Luces preset="pasillo" /><Pasillo puertaAbierta={tramo(t, toma.desde, toma.desde + 1.2, 0.15, 1)} /></>)}
			{toma.set === 'depto' && (<><Luces preset="interior" centro={CENTRO_DEPTO} /><Departamento luz={0.45} /></>)}
			{toma.set === 'escalera' && (<><Luces preset="pasillo" centro={[0, 6, 0]} /><Escalera /></>)}
			{toma.set === 'azotea' && (<><Luces preset="azotea" centro={[0, 0, 2]} /><Azotea /></>)}
			{toma.elenco(t)}
		</>
	);
};

// ---------- sonido ----------
const Sfx: React.FC<{en: number; nombre: string; vol?: number}> = ({en, nombre, vol = 0.35}) => (
	<Sequence from={Math.max(0, Math.round(en * FPS_VECINO))} layout="none">
		<Audio src={staticFile(`${SONIDOS}/${nombre}.wav`)} volume={vol} />
	</Sequence>
);

const Sonidos: React.FC<{n: Narracion; T: Tiempos; lista: Toma[]}> = ({n, T, lista}) => {
	const {en, esc, finDe} = T;
	const cortes = lista.slice(1).map((x) => x.desde);
	return (
		<>
			<Audio src={staticFile(n.audio)} volume={1} />
			<Audio src={staticFile(`${SONIDOS}/musica-vecino.wav`)} volume={0.13} />
			{cortes.map((c, i) => (
				<Sfx key={i} en={c - 0.08} nombre="swoosh-corto" vol={0.12} />
			))}
			<Sfx en={en('raro', 'riega')} nombre="agua-regadera" vol={0.3} />
			<Sfx en={esc('dias').inicio} nombre="pop" vol={0.35} />
			<Sfx en={en('dias', 'día', 2)} nombre="pop" vol={0.35} />
			<Sfx en={esc('puerta').inicio} nombre="pop" vol={0.35} />
			<Sfx en={esc('puerta').inicio + 0.2} nombre="pasos" vol={0.3} />
			<Sfx en={en('puerta', 'ok') + 0.3} nombre="puerta-chirrido" vol={0.35} />
			<Sfx en={esc('grito').inicio - 0.05} nombre="golpe-grave" vol={0.45} />
			<Sfx en={esc('revela').inicio - 0.35} nombre="abrigo" vol={0.4} />
			<Sfx en={esc('revela').inicio - 0.2} nombre="record-scratch" vol={0.35} />
			<Sfx en={esc('huida').inicio + 0.4} nombre="pasos-correr" vol={0.35} />
			<Sfx en={esc('persecucion').inicio} nombre="pasos-correr" vol={0.3} />
			<Sfx en={esc('ruego').inicio - 0.3} nombre="grillos" vol={0.18} />
			<Sfx en={en('secreto', 'porque')} nombre="riser" vol={0.3} />
			<Sfx en={finDe('secreto', 'uno') + 0.15} nombre="abrigo" vol={0.4} />
			<Sfx en={esc('giro').inicio + 0.6} nombre="boing" vol={0.3} />
		</>
	);
};

// ---------- composición ----------
export const VecinoNarrado: React.FC<PropsVecino> = ({narracion}) => {
	const {width, height} = useVideoConfig();
	const frame = useCurrentFrame();
	if (!narracion) {
		return (
			<AbsoluteFill style={{backgroundColor: '#222', color: '#fff', justifyContent: 'center', alignItems: 'center', fontSize: 44, padding: 80, textAlign: 'center', fontFamily: 'sans-serif'}}>
				Falta la narración: voces-reparto.ts + voz-finanzas.ts --audio (ver ESTADO.md)
			</AbsoluteFill>
		);
	}
	const t = frame / FPS_VECINO;
	const T = tiempos(narracion);
	const lista = tomas(T);
	const {en, esc, finDe} = T;
	const golpes = [esc('grito').inicio, esc('revela').inicio + 0.1, en('revela', 'en'), esc('giro').inicio];
	const flashes = [esc('grito').inicio, esc('revela').inicio - 0.35, finDe('secreto', 'uno') + 0.1];
	return (
		<AbsoluteFill style={{backgroundColor: '#1c2230'}}>
			<AbsoluteFill style={{transform: temblor(t, golpes, width / 1080)}}>
				<ThreeCanvas width={width} height={height} shadows camera={{fov: 42, near: 0.05, far: 400}} gl={{antialias: true, preserveDrawingBuffer: true, toneMapping: THREE.NeutralToneMapping}}>
					<Mundo lista={lista} />
				</ThreeCanvas>
			</AbsoluteFill>
			<Viñeta fuerza={0.3} />
			<Binoculares2D desde={esc('dias').inicio} hasta={en('dias', 'día', 2)} />
			<Rotulo desde={esc('dias').inicio} hasta={esc('dias').inicio + 1.6} texto="Día 1" />
			<Rotulo desde={en('dias', 'día', 2)} hasta={en('dias', 'día', 2) + 1.6} texto="Día 2" />
			<Rotulo desde={esc('puerta').inicio} hasta={esc('puerta').inicio + 1.6} texto="Día 3" />
			{flashes.map((f, i) => (
				<Flash key={i} en={f} />
			))}
			<SubtituloAmarillo palabras={narracion.palabras} />
			<Sonidos n={narracion} T={T} lista={lista} />
		</AbsoluteFill>
	);
};
