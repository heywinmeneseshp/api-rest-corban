import { configuracionRepository } from '../../repositories/sistema/configuracion.repository.js';

// Proformas de Sanidad Vegetal: cada comprobante de aspersión se exporta como un pedido de consumo de PSL
// (plantilla «PSL_Pedidos Comerciales y de Consumo», hojas Encabezado y Detalle). Aquí se guardan los códigos PSL fijos
// y el centro de costos destino de cada finca.
const CLAVE = 'proformas_psl_config';

export const PROFORMA_PSL_DEFECTO = {
  control: 'PEDIDOS',
  compania: '32',
  tipoDocumento: 'PEC01',
  tipoConsecutivo: 'PEC01',
  bodega: '001',
  centroCosto: '0103',
  cliente: '811023657',
  establecimiento: '00',
  moneda: 'COP',
  centrosPorFinca: {},
};

async function leer() {
  const c = await configuracionRepository.findByClave(CLAVE);
  let guardado = {};
  try {
    guardado = c?.valor ? JSON.parse(c.valor) || {} : {};
  } catch {
    guardado = {};
  }
  return { ...PROFORMA_PSL_DEFECTO, ...guardado, centrosPorFinca: { ...(guardado.centrosPorFinca || {}) } };
}

export const proformaPslService = {
  getConfig: leer,

  async guardarConfig(datos, actorId) {
    const actual = await leer();
    const nuevo = { ...actual };
    for (const k of Object.keys(PROFORMA_PSL_DEFECTO)) {
      if (k === 'centrosPorFinca' || datos[k] === undefined) continue;
      nuevo[k] = String(datos[k] ?? '').trim();
    }
    if (datos.centrosPorFinca) {
      nuevo.centrosPorFinca = Object.fromEntries(
        Object.entries(datos.centrosPorFinca)
          .map(([f, v]) => [f, String(v ?? '').trim()])
          .filter(([, v]) => v),
      );
    }
    await configuracionRepository.upsert(CLAVE, JSON.stringify(nuevo), actorId);
    return nuevo;
  },
};
