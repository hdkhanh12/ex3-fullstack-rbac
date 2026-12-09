const app = require('./app');
const { connectDatabase } = require('./db');

async function start() {
  if (!process.env.JWT_SECRET) throw new Error('Missing JWT_SECRET');
  await connectDatabase();
  const port = Number(process.env.PORT || 3001);
  app.listen(port, '0.0.0.0', () => console.log(`RBAC API đang lắng nghe tại cổng ${port}`));
}

if (require.main === module) {
  start().catch((error) => {
    console.error('Không khởi động được API.', { error: error.name, code: error.code });
    process.exitCode = 1;
  });
}

module.exports = app;
