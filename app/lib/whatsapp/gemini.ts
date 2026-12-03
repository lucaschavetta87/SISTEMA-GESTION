// Cliente de Gemini para el bot de WhatsApp de CONFIX.
//
// Se usa fetch contra la REST API para no sumar dependencias pesadas al build.

export const MODELO = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

/** Techo de vueltas del bucle de function calling. */
export const MAX_VUELTAS = 4;

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
const TIMEOUT_MS = 25_000;
const MAX_REINTENTOS = 2;

export interface ParteGemini {
  text?: string;
  inlineData?: { mimeType: string; data: string };
  functionCall?: { name: string; args?: Record<string, any>; id?: string };
  functionResponse?: { name: string; response: Record<string, any> };
  thoughtSignature?: string;
}

export interface RespuestaGemini {
  partes: ParteGemini[];
  finishReason?: string;
  tokens?: { entrada?: number; salida?: number; total?: number };
}

export function geminiConfigurado(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function llamarGemini(
  contenidos: { role: string; parts: ParteGemini[] }[],
  tools: unknown[],
  systemInstruction?: string,
): Promise<RespuestaGemini> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('Falta la variable de entorno GEMINI_API_KEY en el servidor.');

  const body: Record<string, any> = {
    contents: contenidos,
    tools,
    generationConfig: {
      // gemini-3.5-flash-lite rechaza thinkingConfig con HTTP 400.
      temperature: 0.2,
      maxOutputTokens: 1024,
    },
  };

  if (systemInstruction) {
    body.systemInstruction = { parts: [{ text: systemInstruction }] };
  }

  const cuerpo = JSON.stringify(body);
  let ultimoError = '';

  for (let intento = 0; intento <= MAX_REINTENTOS; intento++) {
    if (intento > 0) {
      const espera = 400 * 3 ** (intento - 1) + Math.floor(Math.random() * 300);
      await dormir(espera);
    }

    const respuesta = await fetch(`${BASE}/models/${MODELO}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: cuerpo,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (respuesta.ok) {
      const json: any = await respuesta.json();
      const candidato = json?.candidates?.[0];
      return {
        partes: candidato?.content?.parts ?? [],
        finishReason: candidato?.finishReason,
        tokens: {
          entrada: json?.usageMetadata?.promptTokenCount,
          salida: json?.usageMetadata?.candidatesTokenCount,
          total: json?.usageMetadata?.totalTokenCount,
        },
      };
    }

    const detalle = await respuesta.text().catch(() => '');
    ultimoError = `HTTP ${respuesta.status}: ${detalle.slice(0, 300)}`;

    if (respuesta.status === 503 || respuesta.status === 429) {
      if (respuesta.status === 429) {
        const esperaLarga = detalle.match(/retry in (\d+)h/i);
        if (esperaLarga) {
          throw new Error(
            `Cuota diaria de Gemini agotada (429), se restablece en ~${esperaLarga[1]}h. ${detalle.slice(0, 200)}`,
          );
        }
      }
      if (intento < MAX_REINTENTOS) continue;
      throw new Error(`Gemini con alta demanda o cuota por minuto (${respuesta.status}): ${ultimoError}`);
    }

    throw new Error(`Gemini rechazo la peticion (${ultimoError})`);
  }

  throw new Error(`Gemini fallo tras ${MAX_REINTENTOS} reintentos: ${ultimoError}`);
}

export function textoDe(respuesta: RespuestaGemini): string {
  return respuesta.partes
    .filter((p) => typeof p.text === 'string' && p.text.length > 0)
    .map((p) => p.text as string)
    .join('')
    .trim();
}
