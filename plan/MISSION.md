# Mission: Deploy LandForge on an Azure VM

## Why
Deploy this repository from a clean Azure subscription to an internet-accessible, HTTPS-protected LandForge environment that can serve the web app and API, preserve its database and uploads, and support a real sign-in.

## Success looks like
- Create and connect to an Ubuntu Azure VM using an SSH key.
- Run PostgreSQL/PostGIS, Redis, the API, and worker with Docker Compose.
- Serve the built web app and API through a domain with HTTPS.
- Configure auth, initialize the schema and first workspace, and verify health and sign-in.
- Know how to update the deployment and back up its persistent data.

## Constraints
- Start with the repository's existing configuration and clearly identify gaps that prevent a safe working deployment.
- Teach each step for a first-time VM deployer, including where configuration values come from and where they are entered.

## Out of scope
- Kubernetes, high availability, automated CI/CD, and production-grade multi-region disaster recovery.
