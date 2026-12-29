import { Router } from 'express';
import { capacitacionController } from '../../controllers/agricola/capacitacion.controller.js';
import { auth } from '../../middlewares/auth.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import {
  crearCapacitacionSchema,
  actualizarCapacitacionSchema,
  capacitacionUuidSchema,
  responderInvitacionSchema,
  listarCapacitacionesSchema,
  marcarCapacitacionSchema,
  marcarBiometricoSchema,
  firmaCapacitadorSchema,
} from '../../validators/agricola/capacitacion.validator.js';

// Capacitaciones (Colaboradores). Los permisos se validan en el servicio: programar requiere `capacitacion.gestionar`;
// habilitar/cerrar y tomar asistencia biométrica, ser quien la programó (o gestionar); ver y marcar, estar invitado.
const router = Router();

router.get('/', auth, validate(listarCapacitacionesSchema), capacitacionController.listar);
router.get('/mias', auth, capacitacionController.mias);
router.get('/invitaciones-pendientes', auth, capacitacionController.invitacionesPendientes);
router.get('/candidatos', auth, capacitacionController.candidatos);
router.post('/', auth, validate(crearCapacitacionSchema), capacitacionController.crear);
router.get('/:uuid', auth, validate(capacitacionUuidSchema), capacitacionController.detalle);
router.put('/:uuid', auth, validate(actualizarCapacitacionSchema), capacitacionController.actualizar);
router.delete('/:uuid', auth, validate(capacitacionUuidSchema), capacitacionController.eliminar);
router.post('/:uuid/habilitar', auth, validate(capacitacionUuidSchema), capacitacionController.habilitar);
router.post('/:uuid/cerrar', auth, validate(capacitacionUuidSchema), capacitacionController.cerrar);
router.post('/:uuid/firma', auth, validate(firmaCapacitadorSchema), capacitacionController.firmar);
router.post('/:uuid/responder', auth, validate(responderInvitacionSchema), capacitacionController.responder);
router.post('/:uuid/marcar', auth, validate(marcarCapacitacionSchema), capacitacionController.marcar);
router.post('/:uuid/marcar-biometrico', auth, validate(marcarBiometricoSchema), capacitacionController.marcarBiometrico);

export default router;
