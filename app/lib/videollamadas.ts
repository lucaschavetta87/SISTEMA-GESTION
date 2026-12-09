import crypto from 'crypto';

// Token corto que la app Next firma para autenticar al usuario
// contra el servicio de señalización de videollamadas.

export interface TokenLlamada {
  id: number;
  usuario: string;
  nombre: string;
  rol: 'admin' | 'usuario';
  exp: number; // segundos unix
}

export function firmarTokenLlamada(payload: TokenLlamada, secret: string): string {
  const cuerpo = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const firma = crypto.createHmac('sha256', secret).update(cuerpo).digest('base64url');
  return `${cuerpo}.${firma}`;
}
