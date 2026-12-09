import { Router } from 'express';
import { auth } from '../../middlewares/auth.middleware.js';
import { permission } from '../../middlewares/permission.middleware.js';
import { PERMISSIONS } from '../../constants/permissions.constants.js';
import { transportadoraService } from '../../services/agricola/transportadora.service.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { ApiResponse } from '../../utils/ApiResponse.js';

// Maestro de transportadoras: se sincroniza desde Logística (no se crean a mano).
const router = Router();

router.get('/', auth, permission(PERMISSIONS.TRANSPORTADORA_VER), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Transportadoras', data: await transportadoraService.listar() });
}));
router.post('/sincronizar', auth, permission(PERMISSIONS.TRANSPORTADORA_SINCRONIZAR), asyncHandler(async (req, res) => {
  ApiResponse.send(res, { message: 'Transportadoras sincronizadas', data: await transportadoraService.sincronizarDesdeLogistica() });
}));

export default router;
