export const PERMISSIONS = {
  // Módulo Usuarios: una sola restricción — MENU_MAESTROS_USUARIOS (poder
  // ver el módulo) — quien la tenga puede hacer TODO adentro (crear,
  // editar, eliminar, asignar rol, asignar finca), sin permisos granulares
  // aparte. Antes existían usuarios.ver/crear/editar/eliminar/
  // asignar_rol/asignar_finca — retirados (ver migración
  // 20260910000000-retira-permisos-granulares-usuarios.cjs).

  ROLES_VER: 'roles.ver',
  ROLES_CREAR: 'roles.crear',
  ROLES_EDITAR: 'roles.editar',
  ROLES_ELIMINAR: 'roles.eliminar',
  ROLES_ASIGNAR_PERMISO: 'roles.asignar_permiso',

  FINCA_VER: 'finca.ver',
  FINCA_CREAR: 'finca.crear',
  FINCA_EDITAR: 'finca.editar',
  FINCA_ELIMINAR: 'finca.eliminar',

  PRODUCTO_VER: 'producto.ver',
  PRODUCTO_CREAR: 'producto.crear',
  PRODUCTO_EDITAR: 'producto.editar',
  PRODUCTO_ELIMINAR: 'producto.eliminar',
  TRANSPORTADORA_VER: 'transportadora.ver',
  TRANSPORTADORA_SINCRONIZAR: 'transportadora.sincronizar',

  // Fincas que operativamente son una sola dividida en varios registros (ej.
  // "María Margarita" / "Marbella"): agruparlas expande tanto los lotes
  // visibles al elegir cualquiera de ellas como el acceso por finca asignada.
  GRUPO_FINCA_VER: 'grupo_finca.ver',
  GRUPO_FINCA_CREAR: 'grupo_finca.crear',
  GRUPO_FINCA_EDITAR: 'grupo_finca.editar',
  GRUPO_FINCA_ELIMINAR: 'grupo_finca.eliminar',

  // Zonas: agrupación N:M de fincas (una finca puede estar en varias zonas),
  // a diferencia de GrupoFinca que es 1:N.
  ZONA_VER: 'zona.ver',
  ZONA_CREAR: 'zona.crear',
  ZONA_EDITAR: 'zona.editar',
  ZONA_ELIMINAR: 'zona.eliminar',

  LOTE_VER: 'lote.ver',
  LOTE_CREAR: 'lote.crear',
  LOTE_EDITAR: 'lote.editar',
  LOTE_ELIMINAR: 'lote.eliminar',

  // Crear/editar/eliminar planta: sin permiso puntual — cualquier usuario
  // autenticado puede hacerlo, no hace falta granularlo por rol (a
  // diferencia de "ver", que sí sigue gateado).
  PLANTA_VER: 'planta.ver',

  // Ver/crear/editar categoría de planta: sin permiso puntual, mismo
  // criterio — "eliminar" sí sigue siendo granular (es la única acción
  // destructiva de este módulo).
  CATEGORIA_PLANTA_ELIMINAR: 'categoria_planta.eliminar',

  SEMANA_VER: 'semana.ver',
  SEMANA_CREAR: 'semana.crear',
  SEMANA_EDITAR: 'semana.editar',
  SEMANA_ELIMINAR: 'semana.eliminar',

  // Ver/crear/editar/eliminar cualquiera de las 3 evaluaciones (Índice de
  // Infección, Conteo de Hojas, Suma Bruta) y el panel Indicadores usan
  // estos 4 permisos genéricos — ya no hay uno propio por tipo.
  EVALUACION_VER: 'evaluacion.ver',
  EVALUACION_CREAR: 'evaluacion.crear',
  EVALUACION_EDITAR: 'evaluacion.editar',
  EVALUACION_ELIMINAR: 'evaluacion.eliminar',

  // Meta semanal de cantidad de evaluaciones a cumplir, por finca o por
  // lote (y por rango de edad en Conteo de Hojas) — ver
  // objetivoEvaluacion.service.js.
  OBJETIVO_EVALUACION_VER: 'objetivo_evaluacion.ver',
  OBJETIVO_EVALUACION_CREAR: 'objetivo_evaluacion.crear',
  OBJETIVO_EVALUACION_EDITAR: 'objetivo_evaluacion.editar',
  OBJETIVO_EVALUACION_ELIMINAR: 'objetivo_evaluacion.eliminar',

  MOTIVO_REPIQUE_VER: 'motivo_repique.ver',
  MOTIVO_REPIQUE_CREAR: 'motivo_repique.crear',
  MOTIVO_REPIQUE_EDITAR: 'motivo_repique.editar',
  MOTIVO_REPIQUE_ELIMINAR: 'motivo_repique.eliminar',

  MOTIVO_RECUSE_VER: 'motivo_recuse.ver',
  MOTIVO_RECUSE_CREAR: 'motivo_recuse.crear',
  MOTIVO_RECUSE_EDITAR: 'motivo_recuse.editar',
  MOTIVO_RECUSE_ELIMINAR: 'motivo_recuse.eliminar',

  RACIMO_MOVIMIENTO_VER: 'racimo_movimiento.ver',
  RACIMO_MOVIMIENTO_CREAR: 'racimo_movimiento.crear',
  RACIMO_MOVIMIENTO_EDITAR: 'racimo_movimiento.editar',
  RACIMO_MOVIMIENTO_ELIMINAR: 'racimo_movimiento.eliminar',
  // Permiso aparte (no lo tiene nadie por defecto salvo Administrador, que
  // igual se salta toda restricción): permite crear/eliminar movimientos de
  // semanas anteriores a la última semana registrada en esa finca, sin
  // necesidad de ser Administrador ni heredar sus demás poderes.
  RACIMO_MOVIMIENTO_EDITAR_HISTORICO: 'racimo_movimiento.editar_historico',
  // Permiso aparte (no lo tiene nadie por defecto salvo Administrador, mismo
  // criterio que RACIMO_MOVIMIENTO_EDITAR_HISTORICO): permite confirmar el
  // registro de un movimiento aunque deje el saldo de una cohorte en
  // negativo, tanto en el registro manual (Repique/Corte) como en el
  // cargue masivo por archivo.
  RACIMO_MOVIMIENTO_FORZAR_SALDO_NEGATIVO: 'racimo_movimiento.forzar_saldo_negativo',
  // Permiso aparte (no lo tiene nadie por defecto salvo Administrador, mismo
  // criterio que los anteriores): permite eliminar varios movimientos de
  // una sola vez desde la tabla de Movimientos, con casillas de selección.
  RACIMO_MOVIMIENTO_ELIMINAR_MASIVO: 'racimo_movimiento.eliminar_masivo',
  // Permiso aparte (no lo tiene nadie por defecto salvo Administrador, mismo
  // criterio que los anteriores): permite registrar un "ajuste" — un
  // movimiento del mismo tipo (EMBOLSE/REPIQUE/RECUSE/PROCESADO) con
  // cantidad negativa que corrige uno anterior, sin borrar el original.
  RACIMO_MOVIMIENTO_AJUSTAR: 'racimo_movimiento.ajustar',

  PRODUCCION_VER: 'produccion.ver',
  PRODUCCION_CREAR: 'produccion.crear',
  PRODUCCION_ELIMINAR: 'produccion.eliminar',
  // Permiso aparte (no lo tiene nadie por defecto salvo Administrador, mismo
  // criterio que RACIMO_MOVIMIENTO_EDITAR_HISTORICO): sobrescribe cajas ya
  // cargadas de una finca+semana en vez de solo agregar filas nuevas, así
  // que puede corregir en bloque un cargue masivo con errores.
  PRODUCCION_ACTUALIZAR_MASIVO: 'produccion.actualizar_masivo',

  PRONOSTICO_VER: 'pronostico.ver',
  // Proyección anual de embolses y cajas (escenarios con hectáreas nuevas): ver y crear/editar escenarios.
  PROYECCION_VER: 'proyeccion.ver',
  PROYECCION_EDITAR: 'proyeccion.editar',

  // Estimaciones de cajas por finca para las próximas semanas. Un usuario ve
  // solo las estimaciones de las fincas que tiene habilitadas y propias.
  ESTIMACION_VER: 'estimacion.ver',
  ESTIMACION_CREAR: 'estimacion.crear',
  // Nivel más alto del módulo: incluye todo lo de ESTIMACION_CREAR además de
  // poder editar el % de "Distribución por cinta del estimado" (patrón de
  // corte) y las acciones que antes eran ESTIMACION_ELIMINAR/
  // ESTIMACION_ACTUALIZAR_MASIVO (retirados como permisos aparte — ver
  // migración 20260909000000-restructura-permisos-estimaciones.cjs).
  ESTIMACION_EDITAR_DISTRIBUCION: 'estimacion.editar_distribucion',

  // Aprueba o rechaza las re-estimaciones (volver a cargar la estimación de una finca en la misma semana de registro).
  ESTIMACION_APROBAR: 'estimacion.aprobar',
  MENU_ESTIMACIONES: 'menu.estimaciones',

  // Captura diaria de precipitación desde app-corbana (distinta del registro
  // de clima que hace la app móvil): un rol programado debe digitar la
  // precipitación del día anterior o queda bloqueado con un modal hasta
  // ponerse al día. VER es para listar/consultar registros y la
  // configuración; CONFIGURAR es para programar qué rol/finca/semana exige
  // el registro (solo administración).
  PRECIPITACION_DIARIA_VER: 'precipitacion_diaria.ver',
  PRECIPITACION_DIARIA_CONFIGURAR: 'precipitacion_diaria.configurar',

  // Estación Meteorológica (WeatherLink) — módulo aparte, de solo
  // consulta; no comparte datos con Clima ni Precipitación Diaria.
  ESTACION_METEOROLOGICA_VER: 'estacion_meteorologica.ver',

  // Si el rol tiene este permiso, cada registro que haga en Precipitación
  // Diaria también se copia (siempre, la pise o no) al mm de `clima` de esa
  // misma finca+fecha — sin este permiso, Precipitación Diaria sigue sin
  // tocar `clima` en absoluto (solo la reconciliación manual de
  // /inconsistencias escribe cruzado). El camino inverso nunca aplica:
  // registrar en Clima jamás inserta en Precipitación Diaria.
  PRECIPITACION_DIARIA_PROPAGAR_CLIMA: 'precipitacion_diaria.propagar_clima',

  // Resolver inconsistencias entre Precipitación Diaria y Clima (botones
  // "Usar Precipitación Diaria"/"Usar Clima") — permiso propio, separado de
  // CONFIGURAR (que es para programar la captura obligatoria), porque no
  // todo el que registra o propaga a Clima necesita poder resolver
  // conflictos de otras fincas/fechas.
  PRECIPITACION_DIARIA_SINCRONIZAR: 'precipitacion_diaria.sincronizar_precipitaciones',

  // El registro individual de Clima (POST /clima, un día/finca a la vez) no
  // exige permiso puntual — lo usa cualquier usuario autenticado desde la
  // app móvil o el modal de Precipitación Diaria. Este permiso es solo para
  // el cargue masivo por archivo (varios días/fincas de una vez), que sí es
  // una acción de oficina/administración.
  CLIMA_CREAR: 'clima.crear',

  // Igual patrón que Precipitación Diaria, pero para el área total y en
  // producción de los lotes: VER es para consultar la configuración,
  // CONFIGURAR para programar qué rol/finca/fecha exige el registro (solo
  // administración). El registro en sí (desde el modal bloqueante) no exige
  // ningún permiso puntual — ver loteAreaConfig.routes.js.
  AREA_LOTE_VER: 'area_lote.ver',
  AREA_LOTE_CONFIGURAR: 'area_lote.configurar',
  // Agregar y ocultar lotes desde el modal de pendiente de área
  // (Maestros > Área de Lotes lo programa, el modal lo ejecuta). Asignable
  // a roles: quien lo tenga ve los iconos en el modal y puede usar los
  // endpoints sin ser Administrador. Ocultar no borra el lote.
  AREA_LOTE_GESTIONAR_LOTES: 'area_lote.gestionar_lotes',
  // Aprobar o rechazar los cambios de área enviados desde el modal. Quien lo
  // tiene (y el Administrador) aplica sus propios cambios directo, sin pasar
  // por aprobación.
  AREA_LOTE_APROBAR: 'area_lote.aprobar',
  // Editar el área de lotes en una SEMANA ANTERIOR (sin él solo se edita la
  // semana actual). El rol Administrador ya recibe todos los permisos.
  AREA_LOTE_EDITAR_SEMANAS_ANTERIORES: 'area_lote.editar_semanas_anteriores',
  // Actualización MASIVA de áreas por Excel (Maestros > Fincas): exige elegir la semana.
  AREA_LOTE_ACTUALIZAR_MASIVO: 'area_lote.actualizar_masivo',
  AREA_LOTE_FUMIGACION_APP: 'area_lote.fumigacion_app',

  CATEGORIA_LABOR_VER: 'categoria_labor.ver',
  CATEGORIA_LABOR_CREAR: 'categoria_labor.crear',
  CATEGORIA_LABOR_EDITAR: 'categoria_labor.editar',
  CATEGORIA_LABOR_ELIMINAR: 'categoria_labor.eliminar',

  LABOR_VER: 'labor.ver',
  LABOR_CREAR: 'labor.crear',
  LABOR_EDITAR: 'labor.editar',
  LABOR_ELIMINAR: 'labor.eliminar',

  COLABORADOR_VER: 'colaborador.ver',
  COLABORADOR_CREAR: 'colaborador.crear',
  COLABORADOR_EDITAR: 'colaborador.editar',
  COLABORADOR_ELIMINAR: 'colaborador.eliminar',
  CAPACITACION_GESTIONAR: 'capacitacion.gestionar',

  LABOR_PROGRAMACION_VER: 'labor_programacion.ver',
  LABOR_PROGRAMACION_CREAR: 'labor_programacion.crear',
  LABOR_PROGRAMACION_EDITAR: 'labor_programacion.editar',
  LABOR_PROGRAMACION_ELIMINAR: 'labor_programacion.eliminar',

  // Reporte de visitas de sanidad/labor cultural registradas desde la app
  // móvil (Sanidad Vegetal › Evaluación de Labores). Antes reutilizaba
  // labor.ver (el maestro de Labores), lo que impedía asignarlo aparte.
  LABOR_EVALUACION_VER: 'labor_evaluacion.ver',
  LABOR_EVALUACION_CREAR: 'labor_evaluacion.crear',

  PROGRAMACION_CORTE_VER: 'programacion_corte.ver',
  PROGRAMACION_CORTE_CREAR: 'programacion_corte.crear',
  PROGRAMACION_CORTE_ELIMINAR: 'programacion_corte.eliminar',

  // Maestro de Ingredientes Activos (Sanidad Vegetal) — catálogo simple de
  // referencia (ej. Mancozeb, Propiconazol).
  INGREDIENTE_ACTIVO_VER: 'ingrediente_activo.ver',
  INGREDIENTE_ACTIVO_CREAR: 'ingrediente_activo.crear',
  INGREDIENTE_ACTIVO_EDITAR: 'ingrediente_activo.editar',
  INGREDIENTE_ACTIVO_ELIMINAR: 'ingrediente_activo.eliminar',

  SISTEMA_RESET_DATOS: 'sistema.reset_datos',

  // ─── Menú / navegación ───
  // Capa nueva, separada de los permisos granulares de arriba: controla
  // únicamente qué botón del menú lateral se ve y a qué pantalla se puede
  // entrar (bloquea también por URL directa, igual que cualquier otro
  // RequirePermission). Los permisos granulares existentes (finca.ver,
  // infeccion.crear, precipitacion_diaria.configurar, etc.) siguen
  // controlando el backend y las acciones puntuales dentro de cada
  // pantalla — esto no los reemplaza. MENU_<seccion> es el botón de
  // primer nivel (ej. "Maestros"); MENU_<seccion>_<sub> es cada link
  // puntual dentro de esa sección ya visible.
  MENU_MAESTROS: 'menu.maestros',
  MENU_MAESTROS_FINCAS: 'menu.maestros.fincas',
  MENU_MAESTROS_PRODUCTOS: 'menu.maestros.productos',
  MENU_MAESTROS_TRANSPORTADORAS: 'menu.maestros.transportadoras',
  MENU_MAESTROS_GRUPOS_FINCA: 'menu.maestros.grupos_finca',
  MENU_MAESTROS_ZONAS: 'menu.maestros.zonas',
  MENU_MAESTROS_AREA_LOTES: 'menu.maestros.area_lotes',
  MENU_MAESTROS_USUARIOS: 'menu.maestros.usuarios',
  MENU_MAESTROS_ROLES: 'menu.maestros.roles',
  MENU_MAESTROS_SEMANAS: 'menu.maestros.semanas',
  MENU_MAESTROS_CALENDARIO: 'menu.maestros.calendario',
  MENU_MAESTROS_MOTIVOS_REPIQUE: 'menu.maestros.motivos_repique',
  MENU_MAESTROS_MOTIVOS_RECUSE: 'menu.maestros.motivos_recuse',
  MENU_MAESTROS_CATEGORIAS_LABOR: 'menu.maestros.categorias_labor',
  MENU_MAESTROS_LABORES: 'menu.maestros.labores',
  MENU_MAESTROS_ESTADIOS_SIGATOKA: 'menu.maestros.estadios_sigatoka',
  MENU_MAESTROS_COLABORADORES: 'menu.maestros.colaboradores',
  // Maestro de cargos (etiquetas de cargo de usuarios y colaboradores).
  MENU_MAESTROS_CARGOS: 'menu.maestros.cargos',
  CARGO_VER: 'cargo.ver',
  CARGO_CREAR: 'cargo.crear',
  CARGO_EDITAR: 'cargo.editar',
  CARGO_ELIMINAR: 'cargo.eliminar',

  MENU_RACIMOS: 'menu.racimos',
  MENU_RACIMOS_MOVIMIENTOS: 'menu.racimos.movimientos',
  // Cubre los 3 links (Embolse/Repique/Corte), que hoy ya comparten un solo
  // permiso granular (racimo_movimiento.crear) — se mantiene esa agrupación.
  MENU_RACIMOS_REGISTRAR: 'menu.racimos.registrar',
  MENU_RACIMOS_SALDOS_LOTES_CINTAS: 'menu.racimos.saldos_lotes_cintas',
  MENU_RACIMOS_MOVIMIENTOS_SEMANA: 'menu.racimos.movimientos_semana',
  MENU_RACIMOS_REPORTE_EMBOLSES: 'menu.racimos.reporte_embolses',
  MENU_RACIMOS_REPORTE_REPIQUES: 'menu.racimos.reporte_repiques',
  MENU_RACIMOS_LIQUIDACION: 'menu.racimos.liquidacion',

  MENU_LABORES: 'menu.labores',
  MENU_LABORES_CALENDARIO: 'menu.labores.calendario',
  MENU_LABORES_ESTADOS: 'menu.labores.estados',

  MENU_SANIDAD_VEGETAL: 'menu.sanidad_vegetal',
  MENU_SANIDAD_VEGETAL_EVALUACIONES: 'menu.sanidad_vegetal.evaluaciones',
  MENU_SANIDAD_VEGETAL_GRAFICOS: 'menu.sanidad_vegetal.graficos',
  MENU_SANIDAD_VEGETAL_LABORES: 'menu.sanidad_vegetal.labores',
  MENU_SANIDAD_VEGETAL_ALERTAS: 'menu.sanidad_vegetal.alertas',
  MENU_SANIDAD_VEGETAL_OBJETIVOS: 'menu.sanidad_vegetal.objetivos',
  MENU_SANIDAD_VEGETAL_ASPERSIONES: 'menu.sanidad_vegetal.aspersiones',
  MENU_SANIDAD_VEGETAL_PISTAS: 'menu.sanidad_vegetal.pistas',
  // Colaboradores de Sanidad Vegetal: misma tabla que Maestros → Colaboradores, filtrada a los del módulo (permisos propios).
  MENU_SANIDAD_VEGETAL_COLABORADORES: 'menu.sanidad_vegetal.colaboradores',
  SV_COLABORADOR_VER: 'sanidad_vegetal.colaboradores.ver',
  SV_COLABORADOR_CREAR: 'sanidad_vegetal.colaboradores.crear',
  SV_COLABORADOR_EDITAR: 'sanidad_vegetal.colaboradores.editar',
  SV_COLABORADOR_ELIMINAR: 'sanidad_vegetal.colaboradores.eliminar',
  PISTA_VER: 'pista.ver',
  PISTA_CREAR: 'pista.crear',
  PISTA_EDITAR: 'pista.editar',
  PISTA_ELIMINAR: 'pista.eliminar',
  MENU_SANIDAD_VEGETAL_COMPROBANTES_ASPERSION: 'menu.sanidad_vegetal.comprobantes_aspersion',
  MENU_SANIDAD_VEGETAL_INGREDIENTES_ACTIVOS: 'menu.sanidad_vegetal.ingredientes_activos',
  MENU_SANIDAD_VEGETAL_INSUMOS: 'menu.sanidad_vegetal.insumos',

  // Ítems planos del menú (hoy sin submenú propio, un solo código cada uno).
  MENU_PRECIPITACION_DIARIA: 'menu.precipitacion_diaria',
  MENU_ESTACION_METEOROLOGICA: 'menu.estacion_meteorologica',
  MENU_PRODUCCION_SEMANAL: 'menu.produccion_semanal',
  MENU_PRONOSTICO: 'menu.pronostico',
  MENU_PROGRAMACION_CORTE: 'menu.programacion_corte',
  MENU_PRECALIBRACION: 'menu.precalibracion',
  // Precalibración: registros por racimo apto tomados en campo (app móvil).
  PRECALIBRACION_VER: 'precalibracion.ver',
  PRECALIBRACION_CREAR: 'precalibracion.crear',
  PRECALIBRACION_CONFIGURAR: 'precalibracion.configurar',
  CAJA_NACIONAL_VER: 'caja_nacional.ver',
  CAJA_NACIONAL_CREAR: 'caja_nacional.crear',
  CAJA_NACIONAL_EDITAR: 'caja_nacional.editar',
  CAJA_NACIONAL_ELIMINAR: 'caja_nacional.eliminar',
  MENU_MAESTROS_CAJAS_NACIONALES: 'menu.maestros.cajas_nacionales',
  REGISTRO_CAJA_NACIONAL_VER: 'registro_caja_nacional.ver',
  REGISTRO_CAJA_NACIONAL_CREAR: 'registro_caja_nacional.crear',
  REGISTRO_CAJA_NACIONAL_ELIMINAR: 'registro_caja_nacional.eliminar',
  MENU_CAJA_NACIONAL: 'menu.caja_nacional',
  CAJA_MENOR_ADMINISTRAR: 'caja_menor.administrar',
  CERTIFICACION_VER: 'certificacion.ver',
  CERTIFICACION_CREAR: 'certificacion.crear',
  CERTIFICACION_EDITAR: 'certificacion.editar',
  CERTIFICACION_ELIMINAR: 'certificacion.eliminar',
  MENU_CERTIFICACIONES: 'menu.certificaciones',
  PQR_GESTIONAR: 'pqr.gestionar',
  INCIDENTE_GESTIONAR: 'incidente.gestionar',
  INCIDENTE_VER_TODOS: 'incidente.ver_todos',
  MENU_MAESTROS_CAJAS_MENORES: 'menu.maestros.cajas_menores',
  // Virtual: no se asigna a roles; lo agrega el token a quien tiene una caja menor asignada (y el admin lo tiene por tener todos).
  MENU_CAJA_MENOR: 'menu.caja_menor',
  // Asistencia por reconocimiento facial. `marcar` = solo a sí mismo; `marcar_cuadrilla` = a cualquier colaborador de sus fincas.
  ASISTENCIA_VER: 'asistencia.ver',
  ASISTENCIA_MARCAR: 'asistencia.marcar',
  ASISTENCIA_MARCAR_CUADRILLA: 'asistencia.marcar_cuadrilla',
  ASISTENCIA_ELIMINAR: 'asistencia.eliminar',
  ASISTENCIA_LUGARES: 'asistencia.lugares',
  ASISTENCIA_RESUMEN_JORNADAS: 'asistencia.resumen_jornadas',
  ASISTENCIA_NOVEDADES_VER: 'asistencia.novedades.ver',
  ASISTENCIA_REGISTRAR: 'asistencia.registrar',
  ASISTENCIA_NOVEDADES_GESTIONAR: 'asistencia.novedades.gestionar',
  ASISTENCIA_APROBAR_ROSTRO: 'asistencia.aprobar_rostro',
  ASISTENCIA_MARCACION_MANUAL: 'asistencia.marcacion_manual',
  MENU_ASISTENCIA: 'menu.asistencia',
  MENU_REPORTES: 'menu.reportes',

  // Inventarios - FASE 1: Catálogo
  INVENTARIO_DASHBOARD_VER: 'inventario.dashboard.ver',
  INVENTARIO_CATEGORIAS_VER: 'inventario.categorias.ver',
  INVENTARIO_CATEGORIAS_CREAR: 'inventario.categorias.crear',
  INVENTARIO_CATEGORIAS_EDITAR: 'inventario.categorias.editar',
  INVENTARIO_CATEGORIAS_ELIMINAR: 'inventario.categorias.eliminar',
  INVENTARIO_UNIDADES_VER: 'inventario.unidades.ver',
  INVENTARIO_UNIDADES_CREAR: 'inventario.unidades.crear',
  INVENTARIO_UNIDADES_EDITAR: 'inventario.unidades.editar',
  INVENTARIO_UNIDADES_ELIMINAR: 'inventario.unidades.eliminar',
  INVENTARIO_ARTICULOS_VER: 'inventario.articulos.ver',
  INVENTARIO_ARTICULOS_CREAR: 'inventario.articulos.crear',
  INVENTARIO_ARTICULOS_EDITAR: 'inventario.articulos.editar',
  INVENTARIO_ARTICULOS_ELIMINAR: 'inventario.articulos.eliminar',
  INVENTARIO_ALMACENES_VER: 'inventario.almacenes.ver',
  INVENTARIO_ALMACENES_CREAR: 'inventario.almacenes.crear',
  INVENTARIO_ALMACENES_EDITAR: 'inventario.almacenes.editar',
  INVENTARIO_ALMACENES_ELIMINAR: 'inventario.almacenes.eliminar',
  INVENTARIO_ALMACENES_PRECINTO_REGISTRAR: 'inventario.almacenes.precinto_registrar',
  INVENTARIO_ALMACENES_PRECINTO_VER: 'inventario.almacenes.precinto_ver',

  MENU_INVENTARIOS: 'menu.inventarios',
  MENU_INVENTARIOS_DASHBOARD: 'menu.inventarios.dashboard',
  MENU_INVENTARIOS_ARTICULOS: 'menu.inventarios.articulos',
  MENU_INVENTARIOS_CATEGORIAS: 'menu.inventarios.categorias',
  MENU_INVENTARIOS_UNIDADES: 'menu.inventarios.unidades',
  MENU_INVENTARIOS_ALMACENES: 'menu.inventarios.almacenes',

  // Inventarios - FASE 2: Movimientos
  INVENTARIO_MOTIVOS_VER: 'inventario.motivos.ver',
  INVENTARIO_MOTIVOS_CREAR: 'inventario.motivos.crear',
  INVENTARIO_MOTIVOS_EDITAR: 'inventario.motivos.editar',
  INVENTARIO_MOTIVOS_ELIMINAR: 'inventario.motivos.eliminar',
  INVENTARIO_MOVIMIENTOS_VER: 'inventario.movimientos.ver',
  INVENTARIO_MOVIMIENTOS_CREAR: 'inventario.movimientos.crear',

  MENU_INVENTARIOS_MOTIVOS: 'menu.inventarios.motivos',
  MENU_INVENTARIOS_MOVIMIENTOS: 'menu.inventarios.movimientos',
  MENU_INVENTARIOS_CONTEOS: 'menu.inventarios.conteos',
  INVENTARIO_CONTEOS_VER: 'inventario.conteos.ver',
  INVENTARIO_CONTEOS_CREAR: 'inventario.conteos.crear',
  INVENTARIO_CONTEOS_CERRAR: 'inventario.conteos.cerrar',
  INVENTARIO_CONTEOS_APROBAR: 'inventario.conteos.aprobar',

  // Inventarios - FASE 3: Mezclas y Elaboraciones
  INVENTARIO_MEZCLAS_VER: 'inventario.mezclas.ver',
  INVENTARIO_MEZCLAS_CREAR: 'inventario.mezclas.crear',
  INVENTARIO_MEZCLAS_EDITAR: 'inventario.mezclas.editar',
  INVENTARIO_MEZCLAS_ELIMINAR: 'inventario.mezclas.eliminar',
  INVENTARIO_MEZCLAS_ELABORAR: 'inventario.mezclas.elaborar',
  INVENTARIO_MEZCLAS_APROBAR: 'inventario.mezclas.aprobar',

  MENU_INVENTARIOS_MEZCLAS: 'menu.inventarios.mezclas',
  MENU_INVENTARIOS_ELABORACIONES: 'menu.inventarios.elaboraciones',

  // Inventarios - FASE 4: Proformas
  INVENTARIO_PROFORMAS_VER: 'inventario.proformas.ver',
  INVENTARIO_PROFORMAS_CREAR: 'inventario.proformas.crear',
  INVENTARIO_PROFORMAS_EDITAR: 'inventario.proformas.editar',
  INVENTARIO_PROFORMAS_ELIMINAR: 'inventario.proformas.eliminar',
  INVENTARIO_PROFORMAS_CONVERTIR: 'inventario.proformas.convertir',

  MENU_INVENTARIOS_PROFORMAS: 'menu.inventarios.proformas',

  // Inventarios - FASE 5: Equipos + repuestos compatibles
  INVENTARIO_EQUIPOS_VER: 'inventario.equipos.ver',
  INVENTARIO_EQUIPOS_CREAR: 'inventario.equipos.crear',
  INVENTARIO_EQUIPOS_EDITAR: 'inventario.equipos.editar',
  INVENTARIO_EQUIPOS_ELIMINAR: 'inventario.equipos.eliminar',
  INVENTARIO_EQUIPOS_LECTURAS: 'inventario.equipos.lecturas',

  MENU_INVENTARIOS_EQUIPOS: 'menu.inventarios.equipos',

  // Inventarios - FASE 6: Mantenimiento (planes / programaciones / órdenes)
  INVENTARIO_PLANES_VER: 'inventario.planes.ver',
  INVENTARIO_PLANES_CREAR: 'inventario.planes.crear',
  INVENTARIO_PLANES_EDITAR: 'inventario.planes.editar',
  INVENTARIO_PLANES_ELIMINAR: 'inventario.planes.eliminar',

  INVENTARIO_PROGRAMACIONES_VER: 'inventario.programaciones.ver',
  INVENTARIO_PROGRAMACIONES_CREAR: 'inventario.programaciones.crear',
  INVENTARIO_PROGRAMACIONES_EDITAR: 'inventario.programaciones.editar',
  INVENTARIO_PROGRAMACIONES_ELIMINAR: 'inventario.programaciones.eliminar',

  INVENTARIO_ORDENES_VER: 'inventario.ordenes.ver',
  INVENTARIO_ORDENES_CREAR: 'inventario.ordenes.crear',
  INVENTARIO_ORDENES_EDITAR: 'inventario.ordenes.editar',
  INVENTARIO_ORDENES_ELIMINAR: 'inventario.ordenes.eliminar',
  INVENTARIO_ORDENES_CERRAR: 'inventario.ordenes.cerrar',

  SANIDAD_ASPERSIONES_VER: 'sanidad_vegetal.aspersiones.ver',
  SANIDAD_ASPERSIONES_CREAR: 'sanidad_vegetal.aspersiones.crear',
  SANIDAD_ASPERSIONES_EDITAR: 'sanidad_vegetal.aspersiones.editar',
  SANIDAD_ASPERSIONES_ELIMINAR: 'sanidad_vegetal.aspersiones.eliminar',
  SANIDAD_ASPERSIONES_EJECUTAR: 'sanidad_vegetal.aspersiones.ejecutar',
  SANIDAD_ASPERSIONES_REVERTIR: 'sanidad_vegetal.aspersiones.revertir',
  SANIDAD_ASPERSIONES_ENVIAR_CORREO: 'sanidad_vegetal.aspersiones.enviar_correo',
  SANIDAD_ASPERSIONES_EJECUTAR_SIN_AVISO: 'sanidad_vegetal.aspersiones.ejecutar_sin_aviso',
  SANIDAD_ASPERSIONES_REVISAR: 'sanidad_vegetal.aspersiones.revisar',
  SANIDAD_ASPERSIONES_PREPARAR: 'sanidad_vegetal.aspersiones.preparar',
  SANIDAD_ASPERSIONES_VERIFICAR_SELLO: 'sanidad_vegetal.aspersiones.verificar_sello',
  SANIDAD_ASPERSIONES_RESOLVER_NOVEDAD: 'sanidad_vegetal.aspersiones.resolver_novedad',
  SANIDAD_ASPERSIONES_VER_RECETA: 'sanidad_vegetal.aspersiones.ver_receta',
  SANIDAD_COMPROBANTES_ASPERSION_VER: 'sanidad_vegetal.comprobantes_aspersion.ver',
  SANIDAD_COMPROBANTES_ASPERSION_EDITAR: 'sanidad_vegetal.comprobantes_aspersion.editar',
  SANIDAD_COMPROBANTES_ASPERSION_NOTIFICAR: 'sanidad_vegetal.comprobantes_aspersion.notificar',
  SANIDAD_COMPROBANTES_ASPERSION_EMITIR: 'sanidad_vegetal.comprobantes_aspersion.emitir',
  SANIDAD_COMPROBANTES_ASPERSION_ANULAR: 'sanidad_vegetal.comprobantes_aspersion.anular',
  SANIDAD_COMPROBANTES_ASPERSION_ELIMINAR: 'sanidad_vegetal.comprobantes_aspersion.eliminar',

  MENU_INVENTARIOS_PLANES: 'menu.inventarios.planes',
  MENU_INVENTARIOS_PROGRAMACIONES: 'menu.inventarios.programaciones',
  MENU_INVENTARIOS_ORDENES: 'menu.inventarios.ordenes',

  // Inventarios - Proveedores (catálogo para orden_servicios, antes texto libre)
  INVENTARIO_PROVEEDORES_VER: 'inventario.proveedores.ver',
  INVENTARIO_PROVEEDORES_CREAR: 'inventario.proveedores.crear',
  INVENTARIO_PROVEEDORES_EDITAR: 'inventario.proveedores.editar',
  INVENTARIO_PROVEEDORES_ELIMINAR: 'inventario.proveedores.eliminar',

  MENU_INVENTARIOS_PROVEEDORES: 'menu.inventarios.proveedores',

  // Inventarios - Facturas (generadas al convertir una proforma)
  INVENTARIO_FACTURAS_VER: 'inventario.facturas.ver',

};

export const PERMISSIONS_SEED = [
  { codigo: PERMISSIONS.ROLES_VER, nombre: 'Ver roles' },
  { codigo: PERMISSIONS.ROLES_CREAR, nombre: 'Crear roles' },
  { codigo: PERMISSIONS.ROLES_EDITAR, nombre: 'Editar roles' },
  { codigo: PERMISSIONS.ROLES_ELIMINAR, nombre: 'Eliminar roles' },
  { codigo: PERMISSIONS.ROLES_ASIGNAR_PERMISO, nombre: 'Asignar permisos a roles' },

  { codigo: PERMISSIONS.FINCA_VER, nombre: 'Ver fincas' },
  { codigo: PERMISSIONS.FINCA_CREAR, nombre: 'Crear fincas' },
  { codigo: PERMISSIONS.FINCA_EDITAR, nombre: 'Editar fincas' },
  { codigo: PERMISSIONS.FINCA_ELIMINAR, nombre: 'Eliminar fincas' },

  { codigo: PERMISSIONS.PRODUCTO_VER, nombre: 'Ver productos' },
  { codigo: PERMISSIONS.PRODUCTO_CREAR, nombre: 'Crear productos' },
  { codigo: PERMISSIONS.PRODUCTO_EDITAR, nombre: 'Editar productos' },
  { codigo: PERMISSIONS.PRODUCTO_ELIMINAR, nombre: 'Eliminar productos' },

  { codigo: PERMISSIONS.GRUPO_FINCA_VER, nombre: 'Ver grupos de finca' },
  { codigo: PERMISSIONS.GRUPO_FINCA_CREAR, nombre: 'Crear grupos de finca' },
  { codigo: PERMISSIONS.GRUPO_FINCA_EDITAR, nombre: 'Editar grupos de finca' },
  { codigo: PERMISSIONS.GRUPO_FINCA_ELIMINAR, nombre: 'Eliminar grupos de finca' },

  { codigo: PERMISSIONS.ZONA_VER, nombre: 'Ver zonas' },
  { codigo: PERMISSIONS.ZONA_CREAR, nombre: 'Crear zonas' },
  { codigo: PERMISSIONS.ZONA_EDITAR, nombre: 'Editar zonas' },
  { codigo: PERMISSIONS.ZONA_ELIMINAR, nombre: 'Eliminar zonas' },

  { codigo: PERMISSIONS.LOTE_VER, nombre: 'Ver lotes' },
  { codigo: PERMISSIONS.LOTE_CREAR, nombre: 'Crear lotes' },
  { codigo: PERMISSIONS.LOTE_EDITAR, nombre: 'Editar lotes' },
  { codigo: PERMISSIONS.LOTE_ELIMINAR, nombre: 'Eliminar lotes' },

  { codigo: PERMISSIONS.PLANTA_VER, nombre: 'Ver plantas' },

  { codigo: PERMISSIONS.CATEGORIA_PLANTA_ELIMINAR, nombre: 'Eliminar categorías de planta' },

  { codigo: PERMISSIONS.SEMANA_VER, nombre: 'Ver semanas' },
  { codigo: PERMISSIONS.SEMANA_CREAR, nombre: 'Crear semanas' },
  { codigo: PERMISSIONS.SEMANA_EDITAR, nombre: 'Editar semanas' },
  { codigo: PERMISSIONS.SEMANA_ELIMINAR, nombre: 'Eliminar semanas' },

  { codigo: PERMISSIONS.EVALUACION_VER, nombre: 'Ver evaluaciones' },
  { codigo: PERMISSIONS.EVALUACION_CREAR, nombre: 'Crear evaluaciones' },
  { codigo: PERMISSIONS.EVALUACION_EDITAR, nombre: 'Editar evaluaciones' },
  { codigo: PERMISSIONS.EVALUACION_ELIMINAR, nombre: 'Eliminar evaluaciones' },

  { codigo: PERMISSIONS.OBJETIVO_EVALUACION_VER, nombre: 'Ver objetivos de evaluación' },
  { codigo: PERMISSIONS.OBJETIVO_EVALUACION_CREAR, nombre: 'Crear objetivos de evaluación' },
  { codigo: PERMISSIONS.OBJETIVO_EVALUACION_EDITAR, nombre: 'Editar objetivos de evaluación' },
  { codigo: PERMISSIONS.OBJETIVO_EVALUACION_ELIMINAR, nombre: 'Eliminar objetivos de evaluación' },

  { codigo: PERMISSIONS.MOTIVO_REPIQUE_VER, nombre: 'Ver motivos de repique' },
  { codigo: PERMISSIONS.MOTIVO_REPIQUE_CREAR, nombre: 'Crear motivos de repique' },
  { codigo: PERMISSIONS.MOTIVO_REPIQUE_EDITAR, nombre: 'Editar motivos de repique' },
  { codigo: PERMISSIONS.MOTIVO_REPIQUE_ELIMINAR, nombre: 'Eliminar motivos de repique' },

  { codigo: PERMISSIONS.MOTIVO_RECUSE_VER, nombre: 'Ver motivos de recuse' },
  { codigo: PERMISSIONS.MOTIVO_RECUSE_CREAR, nombre: 'Crear motivos de recuse' },
  { codigo: PERMISSIONS.MOTIVO_RECUSE_EDITAR, nombre: 'Editar motivos de recuse' },
  { codigo: PERMISSIONS.MOTIVO_RECUSE_ELIMINAR, nombre: 'Eliminar motivos de recuse' },

  { codigo: PERMISSIONS.RACIMO_MOVIMIENTO_VER, nombre: 'Ver movimientos de racimos' },
  { codigo: PERMISSIONS.RACIMO_MOVIMIENTO_CREAR, nombre: 'Crear movimientos de racimos' },
  { codigo: PERMISSIONS.RACIMO_MOVIMIENTO_EDITAR, nombre: 'Editar movimientos de racimos' },
  { codigo: PERMISSIONS.RACIMO_MOVIMIENTO_ELIMINAR, nombre: 'Eliminar movimientos de racimos' },
  { codigo: PERMISSIONS.RACIMO_MOVIMIENTO_EDITAR_HISTORICO, nombre: 'Crear/eliminar movimientos de semanas anteriores' },
  { codigo: PERMISSIONS.RACIMO_MOVIMIENTO_FORZAR_SALDO_NEGATIVO, nombre: 'Forzar registro de movimientos con saldo negativo' },
  { codigo: PERMISSIONS.RACIMO_MOVIMIENTO_ELIMINAR_MASIVO, nombre: 'Eliminar movimientos de racimos en bloque' },
  { codigo: PERMISSIONS.RACIMO_MOVIMIENTO_AJUSTAR, nombre: 'Registrar ajustes en movimientos de racimos' },

  { codigo: PERMISSIONS.PRODUCCION_VER, nombre: 'Ver producción semanal' },
  { codigo: PERMISSIONS.PRODUCCION_CREAR, nombre: 'Crear producción semanal' },
  { codigo: PERMISSIONS.PRODUCCION_ELIMINAR, nombre: 'Eliminar producción semanal' },
  { codigo: PERMISSIONS.PRODUCCION_ACTUALIZAR_MASIVO, nombre: 'Actualizar en bloque producción semanal ya cargada' },

  { codigo: PERMISSIONS.PRONOSTICO_VER, nombre: 'Ver pronóstico de cajas' },
  { codigo: PERMISSIONS.PROYECCION_VER, nombre: 'Ver proyecciones anuales' },
  { codigo: PERMISSIONS.PROYECCION_EDITAR, nombre: 'Crear y editar escenarios de proyección anual' },

  { codigo: PERMISSIONS.ESTIMACION_VER, nombre: 'Ver estimaciones de fincas' },
  { codigo: PERMISSIONS.ESTIMACION_CREAR, nombre: 'Crear estimaciones de fincas' },
  { codigo: PERMISSIONS.ESTIMACION_EDITAR_DISTRIBUCION, nombre: 'Editar % de distribución del estimado (patrón de corte)' },
  { codigo: PERMISSIONS.ESTIMACION_APROBAR, nombre: 'Aprobar re-estimaciones de fincas' },
  { codigo: PERMISSIONS.MENU_ESTIMACIONES, nombre: 'Ver ítem de menú Estimaciones de Fincas' },

  { codigo: PERMISSIONS.ESTACION_METEOROLOGICA_VER, nombre: 'Ver Estación Meteorológica' },

  { codigo: PERMISSIONS.PRECIPITACION_DIARIA_VER, nombre: 'Ver precipitación diaria y su configuración' },
  { codigo: PERMISSIONS.PRECIPITACION_DIARIA_CONFIGURAR, nombre: 'Programar captura obligatoria de precipitación diaria' },
  { codigo: PERMISSIONS.PRECIPITACION_DIARIA_PROPAGAR_CLIMA, nombre: 'Al registrar Precipitación Diaria, copiar el dato también en Clima' },
  { codigo: PERMISSIONS.PRECIPITACION_DIARIA_SINCRONIZAR, nombre: 'Resolver inconsistencias entre Precipitación Diaria y Clima' },
  { codigo: PERMISSIONS.CLIMA_CREAR, nombre: 'Cargue masivo de clima (precipitación/temperatura/humedad)' },

  { codigo: PERMISSIONS.AREA_LOTE_VER, nombre: 'Ver configuración de área de lotes' },
  { codigo: PERMISSIONS.AREA_LOTE_CONFIGURAR, nombre: 'Programar captura obligatoria de área de lotes' },
  { codigo: PERMISSIONS.AREA_LOTE_GESTIONAR_LOTES, nombre: 'Agregar lotes y ocultar lotes del pendiente de área' },
  { codigo: PERMISSIONS.AREA_LOTE_APROBAR, nombre: 'Aprobar o rechazar cambios de área de lotes' },
  { codigo: PERMISSIONS.AREA_LOTE_EDITAR_SEMANAS_ANTERIORES, nombre: 'Editar el área de lotes de semanas anteriores' },
  { codigo: PERMISSIONS.AREA_LOTE_ACTUALIZAR_MASIVO, nombre: 'Actualización masiva de áreas de lotes (Excel)' },
  { codigo: PERMISSIONS.AREA_LOTE_FUMIGACION_APP, nombre: 'Revisar y actualizar el área de fumigación desde la app móvil (fincas asignadas)' },

  { codigo: PERMISSIONS.CATEGORIA_LABOR_VER, nombre: 'Ver categorías de labor' },
  { codigo: PERMISSIONS.CATEGORIA_LABOR_CREAR, nombre: 'Crear categorías de labor' },
  { codigo: PERMISSIONS.CATEGORIA_LABOR_EDITAR, nombre: 'Editar categorías de labor' },
  { codigo: PERMISSIONS.CATEGORIA_LABOR_ELIMINAR, nombre: 'Eliminar categorías de labor' },

  { codigo: PERMISSIONS.LABOR_VER, nombre: 'Ver labores' },
  { codigo: PERMISSIONS.LABOR_CREAR, nombre: 'Crear labores' },
  { codigo: PERMISSIONS.LABOR_EDITAR, nombre: 'Editar labores' },
  { codigo: PERMISSIONS.LABOR_ELIMINAR, nombre: 'Eliminar labores' },

  { codigo: PERMISSIONS.COLABORADOR_VER, nombre: 'Ver colaboradores' },
  { codigo: PERMISSIONS.COLABORADOR_CREAR, nombre: 'Crear colaboradores' },
  { codigo: PERMISSIONS.COLABORADOR_EDITAR, nombre: 'Editar colaboradores' },
  { codigo: PERMISSIONS.COLABORADOR_ELIMINAR, nombre: 'Eliminar colaboradores' },
  { codigo: PERMISSIONS.CAPACITACION_GESTIONAR, nombre: 'Programar capacitaciones, habilitar la marcación y tomar asistencia biométrica' },

  { codigo: PERMISSIONS.LABOR_PROGRAMACION_VER, nombre: 'Ver el calendario de labores' },
  { codigo: PERMISSIONS.LABOR_PROGRAMACION_CREAR, nombre: 'Programar labores (únicas o recurrentes)' },
  { codigo: PERMISSIONS.LABOR_PROGRAMACION_EDITAR, nombre: 'Editar programaciones de labores' },
  { codigo: PERMISSIONS.LABOR_PROGRAMACION_ELIMINAR, nombre: 'Eliminar programaciones de labores' },

  { codigo: PERMISSIONS.LABOR_EVALUACION_VER, nombre: 'Ver evaluación de labores (visitas de sanidad/labor cultural)' },
  { codigo: PERMISSIONS.LABOR_EVALUACION_CREAR, nombre: 'Registrar evaluaciones de labores (app móvil)' },

  { codigo: PERMISSIONS.PROGRAMACION_CORTE_VER, nombre: 'Ver programación de corte' },
  { codigo: PERMISSIONS.PROGRAMACION_CORTE_CREAR, nombre: 'Cargar programación de corte' },
  { codigo: PERMISSIONS.PROGRAMACION_CORTE_ELIMINAR, nombre: 'Eliminar programación de corte' },

  { codigo: PERMISSIONS.INGREDIENTE_ACTIVO_VER, nombre: 'Ver ingredientes activos' },
  { codigo: PERMISSIONS.INGREDIENTE_ACTIVO_CREAR, nombre: 'Crear ingredientes activos' },
  { codigo: PERMISSIONS.INGREDIENTE_ACTIVO_EDITAR, nombre: 'Editar ingredientes activos' },
  { codigo: PERMISSIONS.INGREDIENTE_ACTIVO_ELIMINAR, nombre: 'Eliminar ingredientes activos' },

  { codigo: PERMISSIONS.SISTEMA_RESET_DATOS, nombre: 'Borrar todos los datos que no vienen de los seeders' },

  { codigo: PERMISSIONS.MENU_MAESTROS, nombre: 'Ver sección Maestros en el menú' },
  { codigo: PERMISSIONS.MENU_MAESTROS_FINCAS, nombre: 'Ver submenú Fincas' },
  { codigo: PERMISSIONS.MENU_MAESTROS_PRODUCTOS, nombre: 'Ver submenú Productos' },
  { codigo: PERMISSIONS.MENU_MAESTROS_TRANSPORTADORAS, nombre: 'Ver submenú Transportadoras' },
  { codigo: PERMISSIONS.TRANSPORTADORA_VER, nombre: 'Ver transportadoras' },
  { codigo: PERMISSIONS.TRANSPORTADORA_SINCRONIZAR, nombre: 'Sincronizar transportadoras con Logística' },
  { codigo: PERMISSIONS.MENU_MAESTROS_GRUPOS_FINCA, nombre: 'Ver submenú Grupos de Finca' },
  { codigo: PERMISSIONS.MENU_MAESTROS_ZONAS, nombre: 'Ver submenú Zonas' },
  { codigo: PERMISSIONS.MENU_MAESTROS_AREA_LOTES, nombre: 'Ver submenú Área de Lotes' },
  { codigo: PERMISSIONS.MENU_MAESTROS_USUARIOS, nombre: 'Ver submenú Usuarios' },
  { codigo: PERMISSIONS.MENU_MAESTROS_ROLES, nombre: 'Ver submenú Roles' },
  { codigo: PERMISSIONS.MENU_MAESTROS_SEMANAS, nombre: 'Ver submenú Semanas' },
  { codigo: PERMISSIONS.MENU_MAESTROS_CALENDARIO, nombre: 'Ver submenú Calendario' },
  { codigo: PERMISSIONS.MENU_MAESTROS_MOTIVOS_REPIQUE, nombre: 'Ver submenú Motivos de Repique' },
  { codigo: PERMISSIONS.MENU_MAESTROS_MOTIVOS_RECUSE, nombre: 'Ver submenú Motivos de Recuse' },
  { codigo: PERMISSIONS.MENU_MAESTROS_CATEGORIAS_LABOR, nombre: 'Ver submenú Categorías de Labor' },
  { codigo: PERMISSIONS.MENU_MAESTROS_LABORES, nombre: 'Ver submenú Labores' },
  { codigo: PERMISSIONS.MENU_MAESTROS_ESTADIOS_SIGATOKA, nombre: 'Ver submenú Estadios de Sigatoka' },
  { codigo: PERMISSIONS.MENU_MAESTROS_COLABORADORES, nombre: 'Ver submenú Colaboradores' },
  { codigo: PERMISSIONS.MENU_MAESTROS_CARGOS, nombre: 'Ver submenú Cargos' },
  { codigo: PERMISSIONS.CARGO_VER, nombre: 'Ver cargos' },
  { codigo: PERMISSIONS.CARGO_CREAR, nombre: 'Crear cargos' },
  { codigo: PERMISSIONS.CARGO_EDITAR, nombre: 'Editar cargos (renombrar actualiza a todos los que lo tienen)' },
  { codigo: PERMISSIONS.CARGO_ELIMINAR, nombre: 'Eliminar cargos sin asignar' },

  { codigo: PERMISSIONS.MENU_RACIMOS, nombre: 'Ver sección Racimos en el menú' },
  { codigo: PERMISSIONS.MENU_RACIMOS_MOVIMIENTOS, nombre: 'Ver submenú Movimientos' },
  { codigo: PERMISSIONS.MENU_RACIMOS_REGISTRAR, nombre: 'Ver submenús Registrar Embolse/Repique/Corte' },
  { codigo: PERMISSIONS.MENU_RACIMOS_SALDOS_LOTES_CINTAS, nombre: 'Ver submenú Saldos × Lotes y Cintas' },
  { codigo: PERMISSIONS.MENU_RACIMOS_MOVIMIENTOS_SEMANA, nombre: 'Ver submenú Movimientos por Semana' },
  { codigo: PERMISSIONS.MENU_RACIMOS_REPORTE_EMBOLSES, nombre: 'Ver submenú Reporte de Embolses' },
  { codigo: PERMISSIONS.MENU_RACIMOS_REPORTE_REPIQUES, nombre: 'Ver submenú Reporte de Repiques' },
  { codigo: PERMISSIONS.MENU_RACIMOS_LIQUIDACION, nombre: 'Ver submenú Liquidación de semanas' },

  { codigo: PERMISSIONS.MENU_LABORES, nombre: 'Ver sección Labores en el menú' },
  { codigo: PERMISSIONS.MENU_LABORES_CALENDARIO, nombre: 'Ver submenú Calendario de Labores' },
  { codigo: PERMISSIONS.MENU_LABORES_ESTADOS, nombre: 'Ver submenú Estados de Labores' },

  { codigo: PERMISSIONS.MENU_SANIDAD_VEGETAL, nombre: 'Ver sección Sanidad Vegetal en el menú' },
  { codigo: PERMISSIONS.MENU_SANIDAD_VEGETAL_EVALUACIONES, nombre: 'Ver submenú Evaluaciones' },
  { codigo: PERMISSIONS.MENU_SANIDAD_VEGETAL_GRAFICOS, nombre: 'Ver submenú Gráficos' },
  { codigo: PERMISSIONS.MENU_SANIDAD_VEGETAL_LABORES, nombre: 'Ver submenú Evaluación de Labores' },
  { codigo: PERMISSIONS.MENU_SANIDAD_VEGETAL_ALERTAS, nombre: 'Ver submenú Alertas' },
  { codigo: PERMISSIONS.MENU_SANIDAD_VEGETAL_OBJETIVOS, nombre: 'Ver submenú Objetivos' },
  { codigo: PERMISSIONS.MENU_SANIDAD_VEGETAL_ASPERSIONES, nombre: 'Ver submenú Programación de Aspersiones' },
  { codigo: PERMISSIONS.MENU_SANIDAD_VEGETAL_PISTAS, nombre: 'Ver submenú Pistas' },
  { codigo: PERMISSIONS.MENU_SANIDAD_VEGETAL_COLABORADORES, nombre: 'Ver submenú Colaboradores (Sanidad Vegetal)' },
  { codigo: PERMISSIONS.SV_COLABORADOR_VER, nombre: 'Ver colaboradores de Sanidad Vegetal y su asistencia' },
  { codigo: PERMISSIONS.SV_COLABORADOR_CREAR, nombre: 'Crear colaboradores de Sanidad Vegetal (y registrar su rostro)' },
  { codigo: PERMISSIONS.SV_COLABORADOR_EDITAR, nombre: 'Editar colaboradores de Sanidad Vegetal (y reforzar su rostro)' },
  { codigo: PERMISSIONS.SV_COLABORADOR_ELIMINAR, nombre: 'Eliminar colaboradores de Sanidad Vegetal' },
  { codigo: PERMISSIONS.PISTA_VER, nombre: 'Ver pistas' },
  { codigo: PERMISSIONS.PISTA_CREAR, nombre: 'Crear pistas' },
  { codigo: PERMISSIONS.PISTA_EDITAR, nombre: 'Editar pistas y sus correos' },
  { codigo: PERMISSIONS.PISTA_ELIMINAR, nombre: 'Eliminar pistas' },
  { codigo: PERMISSIONS.MENU_SANIDAD_VEGETAL_COMPROBANTES_ASPERSION, nombre: 'Ver submenú Comprobante de aspersiones' },
  { codigo: PERMISSIONS.MENU_SANIDAD_VEGETAL_INGREDIENTES_ACTIVOS, nombre: 'Ver submenú Ingredientes Activos' },
  { codigo: PERMISSIONS.MENU_SANIDAD_VEGETAL_INSUMOS, nombre: 'Ver submenú Insumos (Sanidad Vegetal)' },

  { codigo: PERMISSIONS.MENU_PRECIPITACION_DIARIA, nombre: 'Ver ítem de menú Precipitación Diaria' },
  { codigo: PERMISSIONS.MENU_ESTACION_METEOROLOGICA, nombre: 'Ver ítem de menú Estación Meteorológica' },
  { codigo: PERMISSIONS.MENU_PRODUCCION_SEMANAL, nombre: 'Ver ítem de menú Producción Semanal' },
  { codigo: PERMISSIONS.MENU_PRONOSTICO, nombre: 'Ver ítem de menú Pronóstico de Cajas' },
  { codigo: PERMISSIONS.MENU_PROGRAMACION_CORTE, nombre: 'Ver ítem de menú Programación de Corte' },
  { codigo: PERMISSIONS.MENU_PRECALIBRACION, nombre: 'Ver ítem de menú Precalibración' },
  { codigo: PERMISSIONS.PRECALIBRACION_VER, nombre: 'Ver precalibración' },
  { codigo: PERMISSIONS.PRECALIBRACION_CREAR, nombre: 'Registrar precalibración (racimos aptos)' },
  { codigo: PERMISSIONS.PRECALIBRACION_CONFIGURAR, nombre: 'Configurar precalibración (edades y calibres)' },
  { codigo: PERMISSIONS.CAJA_NACIONAL_VER, nombre: 'Ver cajas nacionales (maestro)' },
  { codigo: PERMISSIONS.CAJA_NACIONAL_CREAR, nombre: 'Crear cajas nacionales (maestro)' },
  { codigo: PERMISSIONS.CAJA_NACIONAL_EDITAR, nombre: 'Editar cajas nacionales (maestro)' },
  { codigo: PERMISSIONS.CAJA_NACIONAL_ELIMINAR, nombre: 'Eliminar cajas nacionales (maestro)' },
  { codigo: PERMISSIONS.MENU_MAESTROS_CAJAS_NACIONALES, nombre: 'Ver submenú Cajas nacionales' },
  { codigo: PERMISSIONS.REGISTRO_CAJA_NACIONAL_VER, nombre: 'Ver registros de caja nacional' },
  { codigo: PERMISSIONS.REGISTRO_CAJA_NACIONAL_CREAR, nombre: 'Registrar cajas nacionales' },
  { codigo: PERMISSIONS.REGISTRO_CAJA_NACIONAL_ELIMINAR, nombre: 'Eliminar registros de caja nacional' },
  { codigo: PERMISSIONS.MENU_CAJA_NACIONAL, nombre: 'Ver ítem de menú Caja nacional' },
  { codigo: PERMISSIONS.CERTIFICACION_VER, nombre: 'Ver certificaciones y auditorías' },
  { codigo: PERMISSIONS.CERTIFICACION_CREAR, nombre: 'Crear certificados, auditorías y hallazgos' },
  { codigo: PERMISSIONS.CERTIFICACION_EDITAR, nombre: 'Editar certificados, auditorías, hallazgos y normas' },
  { codigo: PERMISSIONS.CERTIFICACION_ELIMINAR, nombre: 'Eliminar certificados, auditorías, hallazgos y normas' },
  { codigo: PERMISSIONS.MENU_CERTIFICACIONES, nombre: 'Ver sección Certificaciones y auditorías' },
  { codigo: PERMISSIONS.PQR_GESTIONAR, nombre: 'Ver y responder todas las PQR' },
  { codigo: PERMISSIONS.INCIDENTE_VER_TODOS, nombre: 'Ver todos los incidentes' },
  { codigo: PERMISSIONS.INCIDENTE_GESTIONAR, nombre: 'Ver, investigar y cerrar todos los incidentes' },
  { codigo: PERMISSIONS.CAJA_MENOR_ADMINISTRAR, nombre: 'Administrar cajas menores (maestro, ver todas y reembolsar)' },
  { codigo: PERMISSIONS.MENU_MAESTROS_CAJAS_MENORES, nombre: 'Ver submenú Cajas menores (maestro)' },
  { codigo: PERMISSIONS.ASISTENCIA_VER, nombre: 'Ver asistencia' },
  { codigo: PERMISSIONS.ASISTENCIA_MARCAR, nombre: 'Marcar asistencia con rostro (ve solo lo propio)' },
  { codigo: PERMISSIONS.ASISTENCIA_MARCAR_CUADRILLA, nombre: 'Marcar asistencia de la cuadrilla' },
  { codigo: PERMISSIONS.ASISTENCIA_ELIMINAR, nombre: 'Eliminar marcaciones de asistencia' },
  { codigo: PERMISSIONS.ASISTENCIA_LUGARES, nombre: 'Gestionar lugares de asistencia (oficinas y otros)' },
  { codigo: PERMISSIONS.ASISTENCIA_RESUMEN_JORNADAS, nombre: 'Recibir resumen de jornadas incompletas' },
  { codigo: PERMISSIONS.ASISTENCIA_REGISTRAR, nombre: 'Registrar asistencia (solo marcar entradas y salidas; crea y enrola colaboradores nuevos)' },
  { codigo: PERMISSIONS.ASISTENCIA_NOVEDADES_VER, nombre: 'Ver novedades de asistencia (vacaciones, compensatorios...)' },
  { codigo: PERMISSIONS.ASISTENCIA_NOVEDADES_GESTIONAR, nombre: 'Registrar novedades de asistencia' },
  { codigo: PERMISSIONS.ASISTENCIA_APROBAR_ROSTRO, nombre: 'Aprobar nuevos registros de rostro y quitar rostros' },
  { codigo: PERMISSIONS.ASISTENCIA_MARCACION_MANUAL, nombre: 'Ingresar marcaciones manuales (entrada/salida de quien olvidó marcar)' },
  { codigo: PERMISSIONS.MENU_ASISTENCIA, nombre: 'Ver ítem de menú Asistencia' },
  { codigo: PERMISSIONS.MENU_REPORTES, nombre: 'Ver ítem de menú Reportes' },

  { codigo: PERMISSIONS.INVENTARIO_DASHBOARD_VER, nombre: 'Ver dashboard de Inventarios' },
  { codigo: PERMISSIONS.INVENTARIO_CATEGORIAS_VER, nombre: 'Ver categorías de productos (Inventarios)' },
  { codigo: PERMISSIONS.INVENTARIO_CATEGORIAS_CREAR, nombre: 'Crear categorías de productos' },
  { codigo: PERMISSIONS.INVENTARIO_CATEGORIAS_EDITAR, nombre: 'Editar categorías de productos' },
  { codigo: PERMISSIONS.INVENTARIO_CATEGORIAS_ELIMINAR, nombre: 'Eliminar categorías de productos' },
  { codigo: PERMISSIONS.INVENTARIO_UNIDADES_VER, nombre: 'Ver unidades de medida' },
  { codigo: PERMISSIONS.INVENTARIO_UNIDADES_CREAR, nombre: 'Crear unidades de medida' },
  { codigo: PERMISSIONS.INVENTARIO_UNIDADES_EDITAR, nombre: 'Editar unidades de medida' },
  { codigo: PERMISSIONS.INVENTARIO_UNIDADES_ELIMINAR, nombre: 'Eliminar unidades de medida' },
  { codigo: PERMISSIONS.INVENTARIO_ARTICULOS_VER, nombre: 'Ver artículos de inventario' },
  { codigo: PERMISSIONS.INVENTARIO_ARTICULOS_CREAR, nombre: 'Crear artículos de inventario' },
  { codigo: PERMISSIONS.INVENTARIO_ARTICULOS_EDITAR, nombre: 'Editar artículos de inventario' },
  { codigo: PERMISSIONS.INVENTARIO_ARTICULOS_ELIMINAR, nombre: 'Eliminar artículos de inventario' },
  { codigo: PERMISSIONS.INVENTARIO_ALMACENES_VER, nombre: 'Ver almacenes' },
  { codigo: PERMISSIONS.INVENTARIO_ALMACENES_CREAR, nombre: 'Crear almacenes' },
  { codigo: PERMISSIONS.INVENTARIO_ALMACENES_EDITAR, nombre: 'Editar almacenes' },
  { codigo: PERMISSIONS.INVENTARIO_ALMACENES_ELIMINAR, nombre: 'Eliminar almacenes' },
  { codigo: PERMISSIONS.INVENTARIO_ALMACENES_PRECINTO_REGISTRAR, nombre: 'Registrar cierre y apertura con precinto de seguridad' },
  { codigo: PERMISSIONS.INVENTARIO_ALMACENES_PRECINTO_VER, nombre: 'Ver la trazabilidad de los precintos de seguridad' },
  { codigo: PERMISSIONS.MENU_INVENTARIOS, nombre: 'Ver sección Inventarios en el menú' },
  { codigo: PERMISSIONS.MENU_INVENTARIOS_DASHBOARD, nombre: 'Ver submenú Dashboard (Inventarios)' },
  { codigo: PERMISSIONS.MENU_INVENTARIOS_ARTICULOS, nombre: 'Ver submenú Artículos (Inventarios)' },
  { codigo: PERMISSIONS.MENU_INVENTARIOS_CATEGORIAS, nombre: 'Ver submenú Categorías (Inventarios)' },
  { codigo: PERMISSIONS.MENU_INVENTARIOS_UNIDADES, nombre: 'Ver submenú Unidades (Inventarios)' },
  { codigo: PERMISSIONS.MENU_INVENTARIOS_ALMACENES, nombre: 'Ver submenú Almacenes (Inventarios)' },
  { codigo: PERMISSIONS.INVENTARIO_MOTIVOS_VER, nombre: 'Ver motivos (Inventarios)' },
  { codigo: PERMISSIONS.INVENTARIO_MOTIVOS_CREAR, nombre: 'Crear motivos' },
  { codigo: PERMISSIONS.INVENTARIO_MOTIVOS_EDITAR, nombre: 'Editar motivos' },
  { codigo: PERMISSIONS.INVENTARIO_MOTIVOS_ELIMINAR, nombre: 'Eliminar motivos' },
  { codigo: PERMISSIONS.INVENTARIO_MOVIMIENTOS_VER, nombre: 'Ver movimientos de inventario' },
  { codigo: PERMISSIONS.INVENTARIO_MOVIMIENTOS_CREAR, nombre: 'Crear movimientos de inventario' },
  { codigo: PERMISSIONS.MENU_INVENTARIOS_MOTIVOS, nombre: 'Ver submenú Motivos (Inventarios)' },
  { codigo: PERMISSIONS.MENU_INVENTARIOS_MOVIMIENTOS, nombre: 'Ver submenú Movimientos (Inventarios)' },
  { codigo: PERMISSIONS.MENU_INVENTARIOS_CONTEOS, nombre: 'Ver submenú Conteo (Inventarios)' },
  { codigo: PERMISSIONS.INVENTARIO_CONTEOS_VER, nombre: 'Ver conteos de inventario' },
  { codigo: PERMISSIONS.INVENTARIO_CONTEOS_CREAR, nombre: 'Crear y digitar conteos de inventario' },
  { codigo: PERMISSIONS.INVENTARIO_CONTEOS_CERRAR, nombre: 'Cerrar conteos de inventario (aplicar ajustes)' },
  { codigo: PERMISSIONS.INVENTARIO_CONTEOS_APROBAR, nombre: 'Aprobar conteos de inventario (aplicar los ajustes) o devolverlos' },
  { codigo: PERMISSIONS.INVENTARIO_MEZCLAS_VER, nombre: 'Ver mezclas (Inventarios)' },
  { codigo: PERMISSIONS.INVENTARIO_MEZCLAS_CREAR, nombre: 'Crear mezclas' },
  { codigo: PERMISSIONS.INVENTARIO_MEZCLAS_EDITAR, nombre: 'Editar mezclas' },
  { codigo: PERMISSIONS.INVENTARIO_MEZCLAS_ELIMINAR, nombre: 'Eliminar mezclas' },
  { codigo: PERMISSIONS.INVENTARIO_MEZCLAS_ELABORAR, nombre: 'Elaborar mezclas (genera movimientos de inventario)' },
  { codigo: PERMISSIONS.INVENTARIO_MEZCLAS_APROBAR, nombre: 'Aprobar mezclas (activa la receta y su artículo elaborado)' },
  { codigo: PERMISSIONS.MENU_INVENTARIOS_MEZCLAS, nombre: 'Ver submenú Pruebas de laboratorio (Sanidad Vegetal)' },
  { codigo: PERMISSIONS.MENU_INVENTARIOS_ELABORACIONES, nombre: 'Ver submenú Mezclas (Sanidad Vegetal)' },
  { codigo: PERMISSIONS.INVENTARIO_PROFORMAS_VER, nombre: 'Ver proformas (Inventarios)' },
  { codigo: PERMISSIONS.INVENTARIO_PROFORMAS_CREAR, nombre: 'Crear proformas' },
  { codigo: PERMISSIONS.INVENTARIO_PROFORMAS_EDITAR, nombre: 'Editar proformas' },
  { codigo: PERMISSIONS.INVENTARIO_PROFORMAS_ELIMINAR, nombre: 'Eliminar proformas' },
  { codigo: PERMISSIONS.INVENTARIO_PROFORMAS_CONVERTIR, nombre: 'Convertir proforma a factura' },
  { codigo: PERMISSIONS.MENU_INVENTARIOS_PROFORMAS, nombre: 'Ver submenú Proformas (Inventarios)' },
  { codigo: PERMISSIONS.INVENTARIO_EQUIPOS_VER, nombre: 'Ver equipos (Inventarios)' },
  { codigo: PERMISSIONS.INVENTARIO_EQUIPOS_CREAR, nombre: 'Crear equipos' },
  { codigo: PERMISSIONS.INVENTARIO_EQUIPOS_EDITAR, nombre: 'Editar equipos' },
  { codigo: PERMISSIONS.INVENTARIO_EQUIPOS_ELIMINAR, nombre: 'Eliminar equipos' },
  { codigo: PERMISSIONS.INVENTARIO_EQUIPOS_LECTURAS, nombre: 'Registrar lecturas de equipos (km / horas)' },
  { codigo: PERMISSIONS.MENU_INVENTARIOS_EQUIPOS, nombre: 'Ver submenú Equipos (Inventarios)' },
  { codigo: PERMISSIONS.INVENTARIO_PLANES_VER, nombre: 'Ver planes de mantenimiento' },
  { codigo: PERMISSIONS.INVENTARIO_PLANES_CREAR, nombre: 'Crear planes de mantenimiento' },
  { codigo: PERMISSIONS.INVENTARIO_PLANES_EDITAR, nombre: 'Editar planes de mantenimiento' },
  { codigo: PERMISSIONS.INVENTARIO_PLANES_ELIMINAR, nombre: 'Eliminar planes de mantenimiento' },
  { codigo: PERMISSIONS.INVENTARIO_PROGRAMACIONES_VER, nombre: 'Ver programaciones de mantenimiento' },
  { codigo: PERMISSIONS.INVENTARIO_PROGRAMACIONES_CREAR, nombre: 'Crear programaciones de mantenimiento' },
  { codigo: PERMISSIONS.INVENTARIO_PROGRAMACIONES_EDITAR, nombre: 'Editar programaciones de mantenimiento' },
  { codigo: PERMISSIONS.INVENTARIO_PROGRAMACIONES_ELIMINAR, nombre: 'Eliminar programaciones de mantenimiento' },
  { codigo: PERMISSIONS.INVENTARIO_ORDENES_VER, nombre: 'Ver órdenes de mantenimiento' },
  { codigo: PERMISSIONS.INVENTARIO_ORDENES_CREAR, nombre: 'Crear órdenes de mantenimiento' },
  { codigo: PERMISSIONS.INVENTARIO_ORDENES_EDITAR, nombre: 'Editar órdenes de mantenimiento' },
  { codigo: PERMISSIONS.INVENTARIO_ORDENES_ELIMINAR, nombre: 'Eliminar órdenes de mantenimiento' },
  { codigo: PERMISSIONS.INVENTARIO_ORDENES_CERRAR, nombre: 'Cerrar órdenes de mantenimiento (genera salida de inventario)' },

  { codigo: PERMISSIONS.SANIDAD_ASPERSIONES_VER, nombre: 'Ver programaciones de aspersión' },
  { codigo: PERMISSIONS.SANIDAD_ASPERSIONES_CREAR, nombre: 'Programar aspersiones' },
  { codigo: PERMISSIONS.SANIDAD_ASPERSIONES_EDITAR, nombre: 'Editar programaciones de aspersión' },
  { codigo: PERMISSIONS.SANIDAD_ASPERSIONES_ELIMINAR, nombre: 'Eliminar/cancelar programaciones de aspersión' },
  { codigo: PERMISSIONS.SANIDAD_ASPERSIONES_EJECUTAR, nombre: 'Ejecutar aspersión (genera salida de inventario)' },
  { codigo: PERMISSIONS.SANIDAD_ASPERSIONES_REVERTIR, nombre: 'Revertir la ejecución de una aspersión (devuelve los insumos al inventario)' },
  { codigo: PERMISSIONS.SANIDAD_ASPERSIONES_ENVIAR_CORREO, nombre: 'Enviar aviso de aspersión por correo' },
  { codigo: PERMISSIONS.SANIDAD_ASPERSIONES_EJECUTAR_SIN_AVISO, nombre: 'Ejecutar aspersión sin haber enviado el aviso por correo' },
  { codigo: PERMISSIONS.SANIDAD_ASPERSIONES_REVISAR, nombre: 'Marcar aspersiones como revisadas (su firma va en el aviso)' },
  { codigo: PERMISSIONS.SANIDAD_ASPERSIONES_PREPARAR, nombre: 'Preparar y sellar la mezcla de aspersión con dron (descuenta del inventario)' },
  { codigo: PERMISSIONS.SANIDAD_ASPERSIONES_VERIFICAR_SELLO, nombre: 'Verificar el sello de la mezcla antes de asperjar con dron' },
  { codigo: PERMISSIONS.SANIDAD_ASPERSIONES_RESOLVER_NOVEDAD, nombre: 'Resolver novedades del sello y ver las fotos de los sellos' },
  { codigo: PERMISSIONS.SANIDAD_ASPERSIONES_VER_RECETA, nombre: 'Ver la receta (insumos y cantidades) de las aspersiones' },
  { codigo: PERMISSIONS.SANIDAD_COMPROBANTES_ASPERSION_VER, nombre: 'Ver comprobantes de aspersión' },
  { codigo: PERMISSIONS.SANIDAD_COMPROBANTES_ASPERSION_EDITAR, nombre: 'Editar borradores de comprobante de aspersión' },
  { codigo: PERMISSIONS.SANIDAD_COMPROBANTES_ASPERSION_NOTIFICAR, nombre: 'Recibir notificaciones en la app móvil de comprobantes de aspersión (nuevo comprobante y KML)' },
  { codigo: PERMISSIONS.SANIDAD_COMPROBANTES_ASPERSION_EMITIR, nombre: 'Emitir comprobantes de aspersión' },
  { codigo: PERMISSIONS.SANIDAD_COMPROBANTES_ASPERSION_ANULAR, nombre: 'Anular comprobantes de aspersión y regenerar el borrador' },
  { codigo: PERMISSIONS.SANIDAD_COMPROBANTES_ASPERSION_ELIMINAR, nombre: 'Eliminar comprobantes de aspersión (la aspersión queda ejecutada)' },
  { codigo: PERMISSIONS.MENU_INVENTARIOS_PLANES, nombre: 'Ver submenú Planes de Mantenimiento (Inventarios)' },
  { codigo: PERMISSIONS.MENU_INVENTARIOS_PROGRAMACIONES, nombre: 'Ver submenú Programaciones de Mantenimiento (Inventarios)' },
  { codigo: PERMISSIONS.MENU_INVENTARIOS_ORDENES, nombre: 'Ver submenú Órdenes de Mantenimiento (Inventarios)' },

  { codigo: PERMISSIONS.INVENTARIO_PROVEEDORES_VER, nombre: 'Ver proveedores (Inventarios)' },
  { codigo: PERMISSIONS.INVENTARIO_PROVEEDORES_CREAR, nombre: 'Crear proveedores' },
  { codigo: PERMISSIONS.INVENTARIO_PROVEEDORES_EDITAR, nombre: 'Editar proveedores' },
  { codigo: PERMISSIONS.INVENTARIO_PROVEEDORES_ELIMINAR, nombre: 'Eliminar proveedores' },
  { codigo: PERMISSIONS.MENU_INVENTARIOS_PROVEEDORES, nombre: 'Ver submenú Proveedores (Inventarios)' },

  { codigo: PERMISSIONS.INVENTARIO_FACTURAS_VER, nombre: 'Ver facturas generadas desde proformas (Inventarios)' },
];
