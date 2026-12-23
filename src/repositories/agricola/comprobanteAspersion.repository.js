import { Op } from 'sequelize';
import {
  ComprobanteAspersion,
  AspersionProgramacion,
  AspersionProgramacionComponente,
  Finca,
  Semana,
  Mezcla,
  Articulo,
  UnidadMedida,
  Almacen,
  User,
  Pista,
  Colaborador,
  ComprobanteAspersionParticipante,
  ComprobanteAspersionParte,
  ComprobanteAspersionKml,
  ComprobanteAspersionEquipo,
  IngredienteActivo,
} from '../../database/associations.js';

const USUARIO_ATTRS = ['uuid', 'usuario', 'nombre', 'apellido', 'cargo'];

const aspersionInclude = (aspersionWhere, { conInsumos = false } = {}) => ({
  model: AspersionProgramacion,
  as: 'aspersion',
  required: true,
  where: aspersionWhere,
  include: [
    { model: Finca, as: 'finca', attributes: ['uuid', 'nombre', 'codigo', ...(conInsumos ? ['perimetro', 'latitud', 'longitud'] : [])] },
    { model: Semana, as: 'semana', attributes: ['uuid', 'codigo', 'numeroSemana', 'anio'] },
    { model: Almacen, as: 'almacen', attributes: ['uuid', 'nombre', 'codigo'] },
    {
      model: Mezcla,
      as: 'mezcla',
      // Una mezcla eliminada (soft delete) debe seguir viéndose en aspersiones/comprobantes ya registrados.
      paranoid: false,
      attributes: ['id', 'uuid', 'nombre', 'codigo', 'dosisPorHectarea'],
      include: [
        { model: UnidadMedida, as: 'unidadRendimiento', attributes: ['uuid', 'nombre', 'simbolo'] },
        { model: UnidadMedida, as: 'dosisPorHectareaUnidad', attributes: ['uuid', 'nombre', 'simbolo'] },
        // Nombre interno de la mezcla (artículo elaborado): lo muestra el listado de la app móvil.
        { model: Articulo, as: 'articuloElaborado', attributes: ['uuid', 'nombre', 'codigo'], paranoid: false },
      ],
    },
    { model: User, as: 'usuario', attributes: USUARIO_ATTRS },
    // Solo en el detalle: los insumos con sus cantidades definitivas (`cantidad` = lo que se descontó al ejecutar;
    // `cantidadCalculada` = lo de la receta) y la pista. En el listado se omiten para evitar el subquery de un hasMany con limit.
    ...(conInsumos
      ? [
          {
            model: AspersionProgramacionComponente,
            as: 'componentes',
            include: [
              {
                model: Articulo,
                as: 'articulo',
                attributes: ['id', 'uuid', 'nombre', 'codigo', 'dosisPorHectarea', 'concentracionIa'],
                // Ingrediente activo y dosis por hectárea configurada en el insumo (reporte operacional).
                include: [
                  { model: IngredienteActivo, as: 'ingredientesActivos', attributes: ['nombre'], through: { attributes: [] }, required: false },
                  { model: UnidadMedida, as: 'dosisUnidad', attributes: ['nombre', 'simbolo'] },
                ],
              },
              { model: UnidadMedida, as: 'unidad', attributes: ['uuid', 'nombre', 'simbolo'] },
            ],
          },
          { model: Pista, as: 'pista', attributes: ['uuid', 'nombre'], paranoid: false },
        ]
      : []),
  ],
});

const COLABORADOR_ATTRS = ['id', 'uuid', 'nombre', 'apellido', 'cargo', 'documento'];
const USUARIOS_INCLUDE = [
  { model: User, as: 'ejecutadoPor', attributes: USUARIO_ATTRS },
  { model: User, as: 'emitidoPor', attributes: USUARIO_ATTRS },
  { model: User, as: 'anuladoPor', attributes: USUARIO_ATTRS },
  { model: Colaborador, as: 'pilotoColaborador', attributes: COLABORADOR_ATTRS, paranoid: false },
  { model: Colaborador, as: 'pilotoVisible', attributes: COLABORADOR_ATTRS, paranoid: false },
];
// Solo en el detalle (un hasMany con limit en el listado obligaría a un subquery).
const PARTICIPANTES_INCLUDE = {
  model: ComprobanteAspersionParticipante,
  as: 'participantes',
  include: [{ model: Colaborador, as: 'colaborador', attributes: COLABORADOR_ATTRS, paranoid: false }],
};

export const comprobanteAspersionRepository = {
  // `eliminados`: lista SOLO los comprobantes eliminados (borrado lógico), para restaurarlos.
  async findAndCountAll({ limit, offset, estado, fincaUuid, semanaUuid, search, fechaDesde, fechaHasta, fechaAspersionDesde, fechaAspersionHasta, almacenIdsPermitidos, eliminados = false }) {
    const where = {};
    if (eliminados) where.deletedAt = { [Op.ne]: null };
    if (estado) where.estado = estado;
    if (fechaDesde || fechaHasta) {
      where.ejecutadoEn = {};
      if (fechaDesde) where.ejecutadoEn[Op.gte] = new Date(`${fechaDesde}T00:00:00`);
      if (fechaHasta) where.ejecutadoEn[Op.lte] = new Date(`${fechaHasta}T23:59:59`);
    }
    if (search) {
      // Se resuelven primero los ids que coinciden: con `limit` y el include hasMany (kmls) Sequelize arma una subconsulta donde
      // las columnas anidadas ($aspersion.finca.nombre$…) no existen y MySQL falla.
      const like = `%${search}%`;
      const coinciden = await ComprobanteAspersion.findAll({
        attributes: ['id'],
        ...(eliminados ? { paranoid: false } : {}),
        where: {
          [Op.or]: [
            { numero: { [Op.like]: like } },
            { piloto: { [Op.like]: like } },
            { '$aspersion.numero$': { [Op.like]: like } },
            { '$aspersion.mezcla.nombre$': { [Op.like]: like } },
            { '$aspersion.finca.nombre$': { [Op.like]: like } },
          ],
        },
        include: [
          {
            model: AspersionProgramacion,
            as: 'aspersion',
            attributes: [],
            required: false,
            paranoid: false,
            include: [
              { model: Mezcla, as: 'mezcla', attributes: [], required: false, paranoid: false },
              { model: Finca, as: 'finca', attributes: [], required: false, paranoid: false },
            ],
          },
        ],
        raw: true,
      });
      where.id = { [Op.in]: coinciden.map((c) => c.id) };
    }

    const aspersionWhere = {};
    // Fecha de la aspersión (la programada, columna «Fecha» de la lista).
    if (fechaAspersionDesde || fechaAspersionHasta) {
      aspersionWhere.fecha = {};
      if (fechaAspersionDesde) aspersionWhere.fecha[Op.gte] = fechaAspersionDesde;
      if (fechaAspersionHasta) aspersionWhere.fecha[Op.lte] = fechaAspersionHasta;
    }
    if (almacenIdsPermitidos !== null && almacenIdsPermitidos !== undefined) {
      aspersionWhere.almacenId = { [Op.in]: almacenIdsPermitidos };
    }
    if (fincaUuid) {
      const finca = await Finca.findOne({ where: { uuid: fincaUuid } });
      aspersionWhere.fincaId = finca ? finca.id : -1;
    }
    if (semanaUuid) {
      const semana = await Semana.findOne({ where: { uuid: semanaUuid } });
      aspersionWhere.semanaId = semana ? semana.id : -1;
    }

    return ComprobanteAspersion.findAndCountAll({
      where,
      limit,
      offset,
      order: eliminados ? [['deletedAt', 'DESC'], ['id', 'DESC']] : [['ejecutadoEn', 'DESC'], ['id', 'DESC']],
      ...(eliminados ? { paranoid: false } : {}),
      attributes: { exclude: ['kml', 'kmlGeometria'] },
      include: [aspersionInclude(aspersionWhere), ...USUARIOS_INCLUDE, { model: ComprobanteAspersionKml, as: 'kmls', attributes: ['uuid', 'nombre', 'subidoEn'] }],
      distinct: true,
    });
  },

  findByUuid(uuid, { transaction } = {}) {
    return ComprobanteAspersion.findOne({
      where: { uuid },
      attributes: { exclude: ['kml'] },
      include: [
        // Recorridos (sin el archivo original, que se descarga aparte).
        { model: ComprobanteAspersionKml, as: 'kmls', attributes: ['id', 'uuid', 'nombre', 'geometria', 'subidoEn', 'equipoId'] },
        // Equipos de una aspersión dividida (piloto, dron, hectáreas y asistentes).
        {
          model: ComprobanteAspersionEquipo,
          as: 'equipos',
          include: [
            { model: Colaborador, as: 'pilotoColaborador', attributes: COLABORADOR_ATTRS, paranoid: false },
            { model: Colaborador, as: 'pilotoVisible', attributes: COLABORADOR_ATTRS, paranoid: false },
          ],
        },
        aspersionInclude(undefined, { conInsumos: true }),
        ...USUARIOS_INCLUDE,
        PARTICIPANTES_INCLUDE,
        {
          model: ComprobanteAspersionParte,
          as: 'partes',
          include: [
            {
              model: AspersionProgramacion,
              as: 'aspersion',
              attributes: ['id', 'uuid', 'numero'],
              include: [
                {
                  model: AspersionProgramacionComponente,
                  as: 'componentes',
                  include: [
                    // Mismos datos del insumo que en una sola parte: sin ellos el comprobante de varias partes
                    // salia sin ingrediente activo, concentracion ni dosis.
                    {
                      model: Articulo,
                      as: 'articulo',
                      attributes: ['id', 'uuid', 'nombre', 'codigo', 'dosisPorHectarea', 'concentracionIa'],
                      include: [
                        { model: IngredienteActivo, as: 'ingredientesActivos', attributes: ['nombre'], through: { attributes: [] }, required: false },
                        { model: UnidadMedida, as: 'dosisUnidad', attributes: ['nombre', 'simbolo'] },
                      ],
                    },
                    { model: UnidadMedida, as: 'unidad', attributes: ['uuid', 'nombre', 'simbolo'] },
                  ],
                },
              ],
            },
          ],
        },
      ],
      transaction,
    });
  },

  create(data, { transaction } = {}) {
    return ComprobanteAspersion.create(data, { transaction });
  },

  async update(comprobante, data, { transaction } = {}) {
    await comprobante.update(data, { transaction });
    return comprobante;
  },

  // Comprobante vigente de una aspersión (BORRADOR o EMITIDO). Los anulados no
  // cuentan: desde uno anulado se puede regenerar un borrador nuevo.
  activeForAspersion(aspersionProgramacionId, { transaction } = {}) {
    return ComprobanteAspersion.findOne({
      where: { aspersionProgramacionId, estado: { [Op.ne]: 'ANULADO' } },
      transaction,
    });
  },

  // Ids de aspersión (de una página del listado) que ya tienen comprobante
  // vigente. Permite calcular `puedeRegenerar` de todos los anulados de la
  // página con una sola consulta.
  async findActiveAspersionIds(aspersionProgramacionIds, { transaction } = {}) {
    const ids = [...new Set(aspersionProgramacionIds.filter(Boolean))];
    if (!ids.length) return new Set();
    const filas = await ComprobanteAspersion.findAll({
      where: { aspersionProgramacionId: { [Op.in]: ids }, estado: { [Op.ne]: 'ANULADO' } },
      attributes: ['aspersionProgramacionId'],
      raw: true,
      transaction,
    });
    return new Set(filas.map((f) => f.aspersionProgramacionId));
  },
};

export default comprobanteAspersionRepository;
