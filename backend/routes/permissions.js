const express = require('express');
const Permission = require('../models/Permission');
const { requirePermission } = require('../middleware/auth');
const { ApiError, permissionFields } = require('../utils/http');

const router = express.Router();

router.get('/', requirePermission('permissions:read'), async (req, res) => {
  const { resource } = req.query;
  if (Object.keys(req.query).some((key) => key !== 'resource') || (resource !== undefined && typeof resource !== 'string')) {
    throw new ApiError(400, 'INVALID_QUERY_PARAMETER', 'Bộ lọc resource không hợp lệ.');
  }
  const data = await Permission.find(resource ? { resource } : {}).sort('resource code').select(permissionFields).lean();
  res.json({ data, meta: { totalItems: data.length } });
});

module.exports = router;
