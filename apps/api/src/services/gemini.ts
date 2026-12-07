import { z } from 'zod';
import { HttpError, type Config } from '../middleware/security';

const response = z.object({candidates:z.array(z.object({
  finishReason:z.literal('STOP'),
  content:z.object({parts:z.array(z.object({text:z.string().optional(),thought:z.boolean().optional()}))}),
})).min(1)});
export const defaultModel = 'gemini-3.8-flash';
type GeminiConfig = Pick<Config,'GEMINI_API_KEY'|'GEMINI_MODEL'>;
// Gemini accepts a subset of JSON Schema. Keep richer validation on the server.
function providerSchema(schema:z.ZodType) {
  const result = z.toJSONSchema(schema,{
    override:({jsonSchema})=>{
      delete jsonSchema.minLength;
      delete jsonSchema.maxLength;
      delete jsonSchema.pattern;
      delete jsonSchema.format;
    },
  });
  delete result.$schema;
  return result;
}

export function geminiClient(config:GeminiConfig) {
  return async function generate<T>(schema:z.ZodType<T>,instruction:string,input:unknown):Promise<T> {
    if (!config.GEMINI_API_KEY) throw new HttpError(503,'Gemini is not configured. Set GEMINI_API_KEY on the API server.');
    const model = config.GEMINI_MODEL ?? defaultModel;
    const timeout = AbortSignal.timeout(75_000);
    let result:Response;
    try {
      result = await fetch('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent',{
        method:'POST',headers:{'content-type':'application/json','x-goog-api-key':config.GEMINI_API_KEY},
        signal:timeout,redirect:'error',
        body:JSON.stringify({
          systemInstruction:{parts:[{text:instruction}]},
          contents:[{role:'user',parts:[{text:JSON.stringify(input)}]}],
          generationConfig:{...(model===defaultModel&&{thinkingConfig:{thinkingLevel:'LOW'}}),responseMimeType:'application/json',responseJsonSchema:providerSchema(schema),maxOutputTokens:4096},
        }),
      });
    } catch {
      if (timeout.aborted) throw new HttpError(504,'Gemini took too long to respond. Try again.');
      throw new HttpError(502,'Could not connect to Gemini. Try again.');
    }
    if (!result.ok) {
      await result.body?.cancel().catch(()=>undefined);
      if (result.status===402) throw new HttpError(503,'Gemini billing blocked the request. Check your project credits in Google AI Studio.');
      if (result.status===429) throw new HttpError(429,'Gemini quota is currently exhausted. Try again later.');
      if ([401,403,404].includes(result.status)) throw new HttpError(503,'Gemini rejected the configured key or model. Check server configuration.');
      throw new HttpError(502,'Gemini could not complete the request. Try again.');
    }
    try {
      const candidate = response.parse(await result.json()).candidates[0];
      return schema.parse(JSON.parse(candidate.content.parts.filter(part=>!part.thought).map(part=>part.text??'').join('')));
    } catch {
      if (timeout.aborted) throw new HttpError(504,'Gemini took too long to respond. Try again.');
      throw new HttpError(502,'Gemini returned an invalid or incomplete response. Try again.');
    }
  };
}
