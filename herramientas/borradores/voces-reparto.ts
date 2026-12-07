// voces-reparto.ts: genera la voz de un guion con VARIOS personajes usando Piper (gratis, local) y la junta en
// un solo audio, listo para alinear con voz-finanzas.ts --audio.
//
// Cada escena del guion trae `personaje` y `texto` (las llaves {mostrar|decir} se leen con lo de "decir").
// Piper solo tiene una voz latina con licencia libre (es_MX-ald-medium, dominio público), así que cada
// personaje sale de esa voz con otro tono y otra velocidad (ffmpeg rubberband): más grave y lento el vecino,
// más agudo el niño, aguda y corta el gato. Suena sintético; para voces reales, grábalas y usa --audio.
//
//   npx tsx herramientas/borradores/voces-reparto.ts --guion src/borradores/vecino/guion.json \
//       --salida proyectos/2026-12-07-vecino/voz-origen [--pausa-s 0.28]
//
// Salida: <salida>/voz-reparto.wav (48 kHz mono) y <salida>/lineas/NN-<personaje>.wav (una por escena).
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join, resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {correr, fallo} from '../lib/fallo.ts';
import {RAIZ} from '../lib/manifest.ts';

type Escena = {id: string; personaje: string; texto: string};
type Tono = {pitch: number; lengthScale: number; extra?: string};

/** Tono de cada personaje: pitch (factor, 1 = igual), lengthScale de Piper (>1 más lento) y filtros extra. */
const TONOS: Record<string, Tono> = {
	PROTA: {pitch: 1.0, lengthScale: 0.84},
	VECINO: {pitch: 0.78, lengthScale: 1.08, extra: 'aecho=0.6:0.5:35:0.18'},
	NINO: {pitch: 1.5, lengthScale: 0.82},
	GATO: {pitch: 1.9, lengthScale: 1.15},
};
const TONO_DEFECTO: Tono = {pitch: 1.0, lengthScale: 0.9};

const decir = (t: string) => t.replace(/\{([^|}]*)\|([^}]*)\}/g, '$2');

function correrCmd(cmd: string, args: string[], que: string, entrada?: string): void {
	const r = spawnSync(cmd, args, {input: entrada, encoding: 'utf8', maxBuffer: 1 << 26});
	if (r.status !== 0) throw fallo(que, `${cmd} terminó con código ${r.status}`, 'revisa el mensaje de error de abajo', 1, {stderr: r.stderr?.slice(-1500)});
}

function principal(): void {
	const {values} = parseArgs({
		options: {guion: {type: 'string'}, salida: {type: 'string'}, 'pausa-s': {type: 'string', default: '0.28'}},
	});
	if (!values.guion || !values.salida) throw fallo('leer argumentos', 'faltan --guion o --salida', 'pásalos como en el encabezado del archivo', 2);
	const guion = JSON.parse(readFileSync(resolve(values.guion), 'utf8')) as {escenas: Escena[]};
	const salida = resolve(values.salida);
	const dirLineas = join(salida, 'lineas');
	mkdirSync(dirLineas, {recursive: true});

	const py = join(RAIZ, '.venv', 'bin', 'python');
	const modelos = process.env.EDITOR_MODELOS ?? join(homedir(), '.cache', 'video-editor', 'modelos');
	const onnx = join(modelos, 'piper', 'es_MX-ald-medium', 'es_MX-ald-medium.onnx');
	if (!existsSync(py)) throw fallo('preparar Python', `no existe ${py}`, 'crea el .venv e instala piper-tts (ver voz-finanzas.ts)', 2);
	if (!existsSync(onnx)) throw fallo('buscar la voz', `no existe ${onnx}`, 'corre una vez voz-finanzas.ts --tts para que baje la voz', 2);

	const pausa = Number(values['pausa-s']);
	const lista: string[] = [];
	guion.escenas.forEach((e, i) => {
		const tono = TONOS[e.personaje] ?? TONO_DEFECTO;
		const n = String(i + 1).padStart(2, '0');
		const crudo = join(dirLineas, `${n}-${e.personaje}-crudo.wav`);
		const listo = join(dirLineas, `${n}-${e.personaje}.wav`);
		correrCmd(py, ['-m', 'piper', '-m', onnx, '-f', crudo, '--length-scale', tono.lengthScale.toFixed(3), '--sentence-silence', '0.18'], `sintetizar "${e.id}"`, decir(e.texto));
		// recorta el silencio de las puntas, cambia el tono sin cambiar la duración y deja 48 kHz mono
		const filtros = [
			'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.03',
			'areverse',
			'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.06',
			'areverse',
			tono.pitch !== 1 ? `rubberband=pitch=${tono.pitch}:formant=shifted` : '',
			tono.extra ?? '',
			'aresample=48000',
		].filter(Boolean);
		correrCmd('ffmpeg', ['-v', 'error', '-y', '-i', crudo, '-af', filtros.join(','), '-ac', '1', '-ar', '48000', listo], `ajustar el tono de "${e.id}"`);
		lista.push(listo);
		console.log(`${n} ${e.personaje.padEnd(9)} ${decir(e.texto).slice(0, 60)}`);
	});

	// une las líneas con una pausa corta entre cada una
	const silencio = join(dirLineas, 'pausa.wav');
	correrCmd('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=mono`, '-t', pausa.toFixed(3), silencio], 'crear la pausa');
	const concat = join(dirLineas, 'lista.txt');
	writeFileSync(concat, lista.flatMap((f, i) => (i < lista.length - 1 ? [`file '${f}'`, `file '${silencio}'`] : [`file '${f}'`])).join('\n') + '\n');
	const final = join(salida, 'voz-reparto.wav');
	correrCmd('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', concat, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000', '-ac', '1', '-ar', '48000', final], 'unir las líneas');
	console.log(`Listo: ${final}`);
}

correr(principal);
