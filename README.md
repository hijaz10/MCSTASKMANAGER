# MCS Task Manager

A microservices task manager built with Node.js, TypeScript, MongoDB and RabbitMQ. Users register and log in, create tasks, and receive an email notification whenever a task is created.

## Features

- **User service:** registration with duplicate-email detection, login with JWT, a protected user list, input validation (zod) and rate limiting
- **Task service:** create, list, update and delete tasks, and publish an event for each new task
- **Notification service:** sends an email for each new task, driven by RabbitMQ events
- **Reliable messaging:** durable queue, persistent messages and a dead letter queue for messages that cannot be processed
- **Docker:** multi-stage builds, non-root containers, and a production setup with Caddy as an HTTPS reverse proxy
- **API docs:** OpenAPI 3 specification, plus Swagger UI served by each service in development
- **Tests:** unit and integration tests with Jest and supertest

## Architecture

```mermaid
flowchart LR
  Client([Client])

  subgraph Host["Docker Compose host"]
    Caddy["Caddy<br/>HTTPS reverse proxy<br/>ports 80 and 443"]
    US["User service<br/>port 3000<br/>JWT, validation, rate limit"]
    TS["Task service<br/>port 3001"]
    DB[("MongoDB<br/>users and tasks")]

    subgraph MQ["RabbitMQ"]
      Q[["task_created<br/>durable queue"]]
      DLX{{"task_created.dlx<br/>dead letter exchange"}}
      DLQ[["task_created.dlq<br/>dead letter queue"]]
    end

    NS["Notification service"]
  end

  Mail([Gmail SMTP])

  Client -->|HTTPS| Caddy
  Caddy -->|"/api/v1/auth"| US
  Caddy -->|"/api/v1/tasks"| TS
  US --> DB
  TS --> DB
  TS -->|"publish (persistent)"| Q
  Q -->|consume and ack| NS
  NS -->|send email| Mail
  Q -.->|"nack: bad message or email failed"| DLX
  DLX --> DLQ
```

**How a task flows**

1. The client calls the API. In production every request goes through Caddy, which is the only public entry point. In development you call the services directly.
2. The Task service saves the task in MongoDB and publishes a **persistent** message to the **durable** queue `task_created`.
3. The Notification service consumes the message, sends the email through Gmail SMTP, and acknowledges the message.
4. An unreadable message, or an email that fails to send, is rejected without requeueing. RabbitMQ routes it through the dead letter exchange `task_created.dlx` into the queue `task_created.dlq`, where it waits for inspection.

## Tech stack

| Layer                | Technology               |
| -------------------- | ------------------------ |
| Runtime and language | Node.js 22, TypeScript   |
| Web framework        | Express                  |
| Database             | MongoDB with Mongoose    |
| Messaging            | RabbitMQ (amqplib)       |
| Auth and validation  | JWT, bcrypt, zod         |
| Email                | Nodemailer (Gmail SMTP)  |
| Containers           | Docker, Docker Compose   |
| Reverse proxy        | Caddy (production)       |
| API docs             | OpenAPI 3, Swagger UI    |
| Testing              | Jest, ts-jest, supertest |

## Project structure

```
MCSTASKMANAGER/
├── User_service/          registration, login, JWT
├── Task_service/          task CRUD, publishes events
├── Noti_services/         consumes events, sends email
├── docs/                  technical documentation, deployment guide, OpenAPI spec
├── scripts/               server setup and deploy scripts
├── docker-compose.yml     development stack
├── docker-compose.prod.yml  production stack (Caddy, passwords, volumes)
├── Caddyfile              reverse proxy configuration
├── .env.prod.example      production environment template
└── README.md
```

Each service has its own `src/` (config, controllers or consumers, middlewares, models, routes, types, validators), `tests/`, `Dockerfile`, `openapi.yaml` and `package.json`.

## Getting started (development)

### Prerequisites

- [Docker](https://www.docker.com/) with Docker Compose
- Node.js 22 and npm (only needed to run the tests)
- A Gmail account with an [app password](https://support.google.com/accounts/answer/185833), for the email notifications

### Setup

1. Clone the repository:

   ```bash
   git clone https://github.com/hijaz10/MCSTASKMANAGER.git
   cd MCSTASKMANAGER
   ```

2. Create a `.env` file in the project root:

   ```
   JWT_SECRET=<long random string>
   JWT_EXPIRES_IN=1d
   EMAIL_USER=<your gmail address>
   EMAIL_PASS=<your gmail app password>
   ```

   Generate a secret with:

   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```

3. Start everything:

   ```bash
   docker compose up --build
   ```

4. Look for these lines in the logs:
   - `Connected to MongoDB`
   - `User service listening on port 3000`
   - `Task service listening on port 3001`
   - `connected tp RabbitMQ`
   - `Notification service is listening to messages`

| Service                | Address                |
| ---------------------- | ---------------------- |
| User service           | http://localhost:3000  |
| Task service           | http://localhost:3001  |
| RabbitMQ management UI | http://localhost:15672 |

## Configuration

| Variable         | Used by                        | Required | Description                                                         |
| ---------------- | ------------------------------ | -------- | ------------------------------------------------------------------- |
| `JWT_SECRET`     | User service                   | yes      | Secret used to sign tokens. The service refuses to start without it |
| `JWT_EXPIRES_IN` | User service                   | no       | Token lifetime (default `1d`)                                       |
| `MONGO_URI`      | User and Task services         | no       | MongoDB connection string (default `mongodb://mongo:27017/users`)   |
| `RABBITMQ_URL`   | Task and Notification services | no       | RabbitMQ URL (default `amqp://rabbitmq`)                            |
| `EMAIL_USER`     | Notification service           | yes      | Gmail address to send from                                          |
| `EMAIL_PASS`     | Notification service           | yes      | Gmail app password                                                  |

Production only (see `.env.prod.example`): `SITE_ADDRESS` (the public hostname Caddy serves), `MONGO_USER`, `MONGO_PASSWORD`, `RABBITMQ_USER` and `RABBITMQ_PASSWORD`.

## API overview

| Service | Method | Path                     | Auth         | Description                    |
| ------- | ------ | ------------------------ | ------------ | ------------------------------ |
| User    | POST   | `/api/v1/auth/users`     | none         | Register                       |
| User    | POST   | `/api/v1/auth/login`     | none         | Log in, returns a JWT          |
| User    | GET    | `/api/v1/auth/users`     | Bearer token | List users (without passwords) |
| Task    | POST   | `/api/v1/tasks/task`     | none\*       | Create a task                  |
| Task    | GET    | `/api/v1/tasks/task`     | none\*       | List tasks                     |
| Task    | PUT    | `/api/v1/tasks/task/:id` | none\*       | Update a task                  |
| Task    | DELETE | `/api/v1/tasks/task/:id` | none\*       | Delete a task                  |

\* The Task service does not authenticate requests yet (see the roadmap).

The User service limits registration and login to 10 requests per 15 minutes per IP address, and all of its routes to 100 requests per 15 minutes per IP address.

```bash
# Register
curl -X POST http://localhost:3000/api/v1/auth/users \
  -H "Content-Type: application/json" \
  -d '{"name":"Ada Lovelace","email":"ada@example.com","password":"password123"}'

# Log in (the response contains a token)
curl -X POST http://localhost:3000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"ada@example.com","password":"password123"}'

# List users (use the token from the login response)
curl http://localhost:3000/api/v1/auth/users -H "Authorization: Bearer <token>"

# Create a task (an email goes to userEmail)
curl -X POST http://localhost:3001/api/v1/tasks/task \
  -H "Content-Type: application/json" \
  -d '{"title":"Write docs","description":"README","userId":"user-1","userEmail":"ada@example.com"}'
```

### API documentation

- The OpenAPI specification is in [docs/openapi.yaml](docs/openapi.yaml). Each service also keeps its own `openapi.yaml`.
- In the development stack each service serves an interactive Swagger UI at `/api-docs`: http://localhost:3000/api-docs and http://localhost:3001/api-docs.
- Keep `docs/openapi.yaml` and the service copies in sync when an endpoint changes.

## Messaging

| Item                 | Name               | Notes                                               |
| -------------------- | ------------------ | --------------------------------------------------- |
| Queue                | `task_created`     | Durable. Rejected messages are dead-lettered        |
| Dead letter exchange | `task_created.dlx` | Direct and durable. Routing key `task_created.dead` |
| Dead letter queue    | `task_created.dlq` | Durable. Holds messages for manual inspection       |

Inspect the queues:

```bash
docker compose exec rabbitmq rabbitmqctl list_queues name messages
```

## Running the tests

Inside `User_service/`, `Task_service/` or `Noti_services/`:

```bash
npm install
npm test
```

Use TypeScript 5.x (`npm install -D typescript@5`), because `ts-jest` does not support TypeScript 7 yet.

## Production deployment

The production stack is `docker-compose.prod.yml`. Only Caddy is public (ports 80 and 443), and it obtains the HTTPS certificate automatically. MongoDB, RabbitMQ and the services stay on a private Docker network, and the databases require passwords.

```bash
cp .env.prod.example .env.prod      # then fill in real values
docker compose -f docker-compose.prod.yml --env-file .env.prod up --build -d
```

For local testing, leave `SITE_ADDRESS` empty and Caddy serves plain HTTP on port 80. A full step-by-step guide for a single Linux server (written for an AWS EC2 instance on the Free plan, but it works on any Linux host) is in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Known limitations and roadmap

- [x] JWT, validation and rate limiting on the User service
- [x] Durable queue, persistent messages and dead letter queue
- [x] MongoDB and RabbitMQ addresses from environment variables
- [ ] JWT verification and input validation on the Task service
- [ ] Take the notification email from the user's account instead of the request body
- [ ] Retry with delay before dead-lettering, and automatic RabbitMQ reconnect
- [ ] Separate database per service
- [ ] Ports from environment variables

There is no CORS configuration, because the project has no browser frontend.

## Contributing

1. Fork the repository and create a branch: `git checkout -b feature/my-change`
2. Make your changes and add or update tests
3. Run `npm test` in the services you changed
4. Open a pull request that explains what changed and why

## License

No license has been chosen yet.

## Author

HIJAZ ([@hijaz10](https://github.com/hijaz10))
