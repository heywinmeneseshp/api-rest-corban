import { Op } from 'sequelize';
import { sequelize } from '../../database/connection.js';
import { CajaMenorConcepto, CajaMenorGasto, CajaMenorGastoConcepto, Proveedor } from '../../database/associations.js';
import { ApiError } from '../../utils/ApiError.js';

// Catálogo de conceptos de caja menor y uso del catálogo general de proveedores (Inventarios → Proveedores, NIT en
// `identificacion`). Al guardar un gasto, el concepto o proveedor que no existe se crea solo. Un NIT no se repite.

/** NIT sin espacios, puntos ni guion (900.123.456-7 → 9001234567); vacío → null. */
export const normalizarNit = (nit) => {
  const n = String(nit ?? '').replace(/[\s.-]/g, '').toUpperCase();
  return n || null;
};
const limpiar = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();

const conceptoDto = (c) => ({ uuid: c.uuid, nombre: c.nombre, estado: c.estado, usos: c.get('usos') !== undefined ? Number(c.get('usos')) : undefined });

/** Proveedor (no eliminado) con ese NIT, comparando sin espacios, puntos ni guion. */
export async function proveedorConNit(nit, exceptoId = null, transaction) {
  const n = normalizarNit(nit);
  if (!n) return null;
  return Proveedor.findOne({
    where: {
      [Op.and]: [
        sequelize.where(sequelize.fn('UPPER', sequelize.fn('REPLACE', sequelize.fn('REPLACE', sequelize.fn('REPLACE', sequelize.col('identificacion'), ' ', ''), '.', ''), '-', '')), n),
        ...(exceptoId ? [{ id: { [Op.ne]: exceptoId } }] : []),
      ],
    },
    transaction,
  });
}

// Recalcula el resumen `gasto.concepto` de los gastos indicados con sus renglones.
async function rehacerResumen(gastoIds, transaction) {
  if (!gastoIds.length) return;
  const renglones = await CajaMenorGastoConcepto.findAll({ where: { gastoId: { [Op.in]: gastoIds } }, order: [['gastoId', 'ASC'], ['orden', 'ASC']], transaction });
  const porGasto = new Map();
  for (const r of renglones) porGasto.set(r.gastoId, [...(porGasto.get(r.gastoId) || []), r.concepto]);
  for (const [id, lista] of porGasto) {
    const resumen = lista.join('; ');
    await CajaMenorGasto.update({ concepto: resumen.length > 255 ? `${resumen.slice(0, 252)}...` : resumen }, { where: { id }, transaction, paranoid: false });
  }
}

export const cajaMenorCatalogoService = {
  /**
   * Al guardar un gasto: crea los conceptos nuevos y el proveedor si no existe. Devuelve el proveedor y NIT con los que
   * debe quedar el gasto: si el NIT ya es de un proveedor, se usa el nombre del catálogo (un NIT = un proveedor).
   */
  async registrarDeGasto({ conceptos = [], proveedor, nit }, transaction) {
    for (const nombre of new Set(conceptos.map(limpiar).filter(Boolean))) {
      const existe = await CajaMenorConcepto.findOne({ where: { nombre }, transaction });
      if (!existe) await CajaMenorConcepto.create({ nombre }, { transaction });
      else if (!existe.estado) await existe.update({ estado: true }, { transaction });
    }
    const nombre = limpiar(proveedor).slice(0, 150);
    const nitN = normalizarNit(nit);
    if (!nombre && !nitN) return { proveedor: null, nit: null };
    if (nitN) {
      const porNit = await proveedorConNit(nitN, null, transaction);
      if (porNit) {
        // Un NIT = un proveedor: no se acepta otro nombre con un NIT que ya existe.
        if (nombre && nombre.toLowerCase() !== porNit.nombre.toLowerCase()) {
          throw ApiError.conflict(`El NIT ${nitN} ya es del proveedor «${porNit.nombre}». Escoge ese proveedor o corrige el NIT.`);
        }
        return { proveedor: porNit.nombre, nit: nitN };
      }
      if (!nombre) throw ApiError.badRequest('Escribe el nombre del proveedor de ese NIT');
    }
    const porNombre = await Proveedor.findOne({ where: { nombre }, paranoid: false, transaction });
    if (porNombre) {
      const nitCat = normalizarNit(porNombre.identificacion);
      if (nitN && nitCat && nitCat !== nitN) throw ApiError.badRequest(`El proveedor «${porNombre.nombre}» tiene el NIT ${porNombre.identificacion}, no ${nitN}`);
      const cambios = {};
      if (nitN && !nitCat) cambios.identificacion = nitN;
      if (porNombre.deletedAt) await porNombre.restore({ transaction });
      if (!porNombre.estado) cambios.estado = true;
      if (Object.keys(cambios).length) await porNombre.update(cambios, { transaction });
      return { proveedor: porNombre.nombre, nit: nitN || nitCat };
    }
    await Proveedor.create({ nombre, identificacion: nitN, estado: true }, { transaction });
    return { proveedor: nombre, nit: nitN };
  },

  async sugerencias() {
    const [conceptos, proveedores] = await Promise.all([
      CajaMenorConcepto.findAll({ where: { estado: true }, order: [['nombre', 'ASC']] }),
      Proveedor.findAll({ where: { estado: true }, order: [['nombre', 'ASC']] }),
    ]);
    return { conceptos: conceptos.map((c) => c.nombre), proveedores: proveedores.map((p) => ({ proveedor: p.nombre, nit: p.identificacion || null })) };
  },

  // ---------- Conceptos ----------
  async listarConceptos() {
    const lista = await CajaMenorConcepto.findAll({
      attributes: { include: [[sequelize.literal('(SELECT COUNT(*) FROM caja_menor_gasto_conceptos c JOIN caja_menor_gastos g ON g.id = c.gasto_id WHERE g.deleted_at IS NULL AND c.concepto = `CajaMenorConcepto`.`nombre`)'), 'usos']] },
      order: [['nombre', 'ASC']],
    });
    return lista.map(conceptoDto);
  },

  async crearConcepto({ nombre, estado }) {
    const n = limpiar(nombre);
    if (!n) throw ApiError.badRequest('Escribe el concepto');
    if (await CajaMenorConcepto.findOne({ where: { nombre: n } })) throw ApiError.conflict(`Ya existe el concepto «${n}»`);
    return conceptoDto(await CajaMenorConcepto.create({ nombre: n, estado: estado ?? true }));
  },

  /** Renombrar también cambia el texto en los gastos que lo usan. */
  async editarConcepto(uuid, { nombre, estado }) {
    const c = await CajaMenorConcepto.findOne({ where: { uuid } });
    if (!c) throw ApiError.notFound('Concepto no encontrado');
    return sequelize.transaction(async (transaction) => {
      const data = {};
      if (estado !== undefined) data.estado = estado;
      if (nombre !== undefined) {
        const n = limpiar(nombre);
        if (!n) throw ApiError.badRequest('Escribe el concepto');
        if (n !== c.nombre) {
          const otro = await CajaMenorConcepto.findOne({ where: { nombre: n, id: { [Op.ne]: c.id } }, transaction });
          if (otro) throw ApiError.conflict(`Ya existe el concepto «${n}»: usa «Unir» para juntarlos`);
          const renglones = await CajaMenorGastoConcepto.findAll({ where: { concepto: c.nombre }, attributes: ['gastoId'], transaction });
          await CajaMenorGastoConcepto.update({ concepto: n }, { where: { concepto: c.nombre }, transaction });
          await rehacerResumen([...new Set(renglones.map((r) => r.gastoId))], transaction);
          data.nombre = n;
        }
      }
      await c.update(data, { transaction });
      return conceptoDto(c);
    });
  },

  /** Une `uuid` en `destinoUuid`: los gastos pasan a usar el destino y el origen se borra. */
  async unirConcepto(uuid, destinoUuid) {
    const [o, d] = await Promise.all([CajaMenorConcepto.findOne({ where: { uuid } }), CajaMenorConcepto.findOne({ where: { uuid: destinoUuid } })]);
    if (!o || !d) throw ApiError.notFound('Concepto no encontrado');
    if (o.id === d.id) throw ApiError.badRequest('Escoge otro concepto');
    await sequelize.transaction(async (transaction) => {
      const renglones = await CajaMenorGastoConcepto.findAll({ where: { concepto: o.nombre }, attributes: ['gastoId'], transaction });
      await CajaMenorGastoConcepto.update({ concepto: d.nombre }, { where: { concepto: o.nombre }, transaction });
      await rehacerResumen([...new Set(renglones.map((r) => r.gastoId))], transaction);
      await o.destroy({ transaction });
    });
  },

  async eliminarConcepto(uuid) {
    const c = await CajaMenorConcepto.findOne({ where: { uuid } });
    if (!c) throw ApiError.notFound('Concepto no encontrado');
    const usos = await CajaMenorGastoConcepto.count({ where: { concepto: c.nombre } });
    if (usos) throw ApiError.badRequest(`«${c.nombre}» está en ${usos} gasto(s): desactívalo o únelo con otro`);
    await c.destroy();
  },
};

export default cajaMenorCatalogoService;
