// Regla: el área bruta siempre es MAYOR que el área en producción (ni inferior ni igual). Un lote sin producción (0) no la exige.
export function brutaNoSuperaProduccion(bruta, produccion) {
  if (bruta === null || bruta === undefined || produccion === null || produccion === undefined) return false;
  return Number(produccion) > 0 && Number(produccion) >= Number(bruta) - 0.005;
}

export function mensajeBrutaProduccion(bruta, produccion) {
  return `El área bruta (${Number(bruta)} ha) debe ser mayor que el área en producción (${Number(produccion)} ha): no puede ser inferior ni igual`;
}
