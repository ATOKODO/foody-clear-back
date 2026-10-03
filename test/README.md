The PostgreSQL contract suite exercises the real HTTP DTOs, stock transactions,
nutrition deletion, removal of standalone nutrition CRUD endpoints and the inventory allocation migration. It creates a database
named `foody_contract_<pid>` and drops only that database after the run.

Start a local PostgreSQL server with a user permitted to create databases, then run:

```sh
FOODY_CONTRACT_PG_PORT=5432 FOODY_CONTRACT_PG_USER=postgres npm run test:contract
```

Set `FOODY_CONTRACT_PG_PASSWORD` if authentication requires it. The suite always
connects to `127.0.0.1`; it does not read the application's database configuration.
