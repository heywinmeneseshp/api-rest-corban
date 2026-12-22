import { AsyncLocalStorage } from 'node:async_hooks';

// Contexto de la petición en curso (quién la hizo), para registrar historiales desde los hooks de los modelos
// sin tener que pasar el usuario por cada función. Se llena en auth.middleware.
export const requestContext = new AsyncLocalStorage();

export const usuarioActualId = () => requestContext.getStore()?.userId ?? null;
