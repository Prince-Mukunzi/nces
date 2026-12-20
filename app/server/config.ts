import { z } from 'zod';

const env = z.object({
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//),
  PORT: z.coerce.number().int().default(8080),
  HOST: z.string().default('0.0.0.0'),
  PUBLIC_URL: z.url().transform((url) => url.replace(/\/$/, '')),
});

export const config = env.parse(process.env);
