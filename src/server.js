const { migrate } = require('./migrate');
const { createApp } = require('./app');
const { seedAdmin, seedCompany } = require('./seed');

if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) { console.error('JWT_SECRET must be set in production'); process.exit(1); }

const port = Number(process.env.PORT) || 3000;

migrate()
  .then(seedAdmin)
  .then(seedCompany)
  .then(() => createApp().listen(port, () => console.log(`listening on ${port}`)))
  .catch((err) => { console.error(err); process.exit(1); });
