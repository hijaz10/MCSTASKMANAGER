# Deployment Guide (single server, AWS Free plan)

One EC2 server runs the whole stack with Docker Compose. Caddy is the only public entry point and handles HTTPS. MongoDB, RabbitMQ and the three services stay on a private Docker network.

## 1. Prerequisites

- AWS account on the **Free plan** (check Billing: credits remaining)
- A free DuckDNS name, for example `mcs-api-name.duckdns.org`
- Three new secrets, kept outside the repo: `JWT_SECRET`, `MONGO_PASSWORD`, `RABBITMQ_PASSWORD`
- A Gmail app password for the notification service
- OpenSSH on your PC (`ssh -V`)

Generate the secrets:

```powershell
node -e "const c=require('crypto'); console.log('JWT_SECRET='+c.randomBytes(48).toString('hex')); console.log('MONGO_PASSWORD='+c.randomBytes(24).toString('hex')); console.log('RABBITMQ_PASSWORD='+c.randomBytes(24).toString('hex'))"
```

## 2. Launch the server

In the AWS console, open **EC2**, then **Launch instance**:

| Setting        | Value                                                             |
| -------------- | ----------------------------------------------------------------- |
| Name           | `mcs-server`                                                      |
| Image          | Ubuntu Server 24.04 LTS                                           |
| Instance type  | `t3.small` (must say Free tier eligible)                          |
| Key pair       | Create new, RSA, `.pem` format, name `mcs-key`. Download it once. |
| Storage        | 20 GiB gp3                                                        |
| Security group | SSH (22) from **My IP**; HTTP (80) and HTTPS (443) from anywhere  |

Never commit the `.pem` file. Restrict its permissions so OpenSSH accepts it:

```powershell
icacls "$env:USERPROFILE\.ssh\mcs-key.pem" /inheritance:r
icacls "$env:USERPROFILE\.ssh\mcs-key.pem" /grant:r "$($env:USERNAME):(R)"
```

## 3. Fixed IP and DNS

1. EC2, then **Elastic IPs**, then **Allocate**, then **Associate** with `mcs-server`.
2. In DuckDNS, set the current IP of your name to the Elastic IP.
3. Check: `nslookup <your-name>.duckdns.org` returns that IP.

DNS must resolve **before** the first deploy, or Caddy's certificate request fails.

## 4. Connect and prepare the server

```powershell
ssh -i "$env:USERPROFILE\.ssh\mcs-key.pem" ubuntu@<ELASTIC_IP>
```

On the server, create a read-only deploy key for the private repo:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/deploy_key -N ""
cat ~/.ssh/deploy_key.pub
```

Add the printed key on GitHub under the repo, **Settings**, **Deploy keys**, **Add deploy key** (leave write access off). Then:

```bash
printf 'Host github.com\n  IdentityFile ~/.ssh/deploy_key\n  IdentitiesOnly yes\n' >> ~/.ssh/config
git clone -b refactoring git@github.com:hijaz10/MCSTASKMANAGER.git
cd MCSTASKMANAGER
bash scripts/server-setup.sh
```

Log out and back in (so the `docker` group applies), then `cd MCSTASKMANAGER` again.

## 5. Configure and deploy

```bash
nano .env.prod
chmod 600 .env.prod
```

```
SITE_ADDRESS=<your-name>.duckdns.org
JWT_SECRET=<generated>
JWT_EXPIRES_IN=1d
EMAIL_USER=<gmail address>
EMAIL_PASS=<gmail app password>
MONGO_USER=appadmin
MONGO_PASSWORD=<generated>
RABBITMQ_USER=app
RABBITMQ_PASSWORD=<generated>
```

```bash
bash scripts/deploy.sh
```

The first build takes several minutes on a small server.

## 6. Verify

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod ps
docker compose -f docker-compose.prod.yml --env-file .env.prod logs --tail 20 caddy notification-service
```

From your PC:

```powershell
Invoke-RestMethod https://<your-name>.duckdns.org/health
Invoke-RestMethod -Method Post -Uri https://<your-name>.duckdns.org/api/v1/auth/users -ContentType "application/json" -Body '{"name":"Test User","email":"test@example.com","password":"password123"}'
```

## 7. Operations

```bash
# Update to the latest code
bash scripts/deploy.sh

# Logs and restart
docker compose -f docker-compose.prod.yml --env-file .env.prod logs -f --tail 50 task-service
docker compose -f docker-compose.prod.yml --env-file .env.prod restart task-service

# Inspect queues (including the dead letter queue)
docker compose -f docker-compose.prod.yml --env-file .env.prod exec rabbitmq rabbitmqctl list_queues name messages

# Database backup (copy the file off the server afterwards)
docker compose -f docker-compose.prod.yml --env-file .env.prod exec -T mongo sh -c 'mongodump --username "$MONGO_INITDB_ROOT_USERNAME" --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --db users --archive --gzip' > backup-$(date +%F).archive.gz
```

## 8. Keeping costs at zero

- Usage comes out of the free credits. **Stop** (not terminate) the instance when you aren't testing. Compute billing stops, and the containers restart on their own when you start it again.
- Check Billing, then Credits, every week.
- Never click an upgrade-to-Paid prompt.
- To shut everything down: terminate the instance, release the Elastic IP, delete leftover volumes and snapshots.

## 9. Troubleshooting

| Symptom                                | Fix                                                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Caddy cannot get a certificate         | The DuckDNS name does not point at the server yet, or ports 80 and 443 are closed in the security group |
| `Permission denied (publickey)` on SSH | Wrong key path, or the `.pem` permissions step was skipped                                              |
| SSH stops working later                | Your home IP changed. Update the SSH rule in the security group                                         |
| Build is killed or out of memory       | Check the swap file with `free -h` and run `deploy.sh` again                                            |
| A service cannot reach Mongo           | `MONGO_PASSWORD` was changed after the first start. Remove the Mongo volume (data is lost) and redeploy |
| Notification emails fail               | Check `EMAIL_USER` and `EMAIL_PASS`. Failed messages wait in `task_created.dlq`                         |
