# Azure VM Deployment Resources

## Knowledge

- [Quickstart: Create a Linux virtual machine in the Azure portal](https://learn.microsoft.com/azure/virtual-machines/linux/quick-create-portal?tabs=ubuntu)
  Official steps for an Ubuntu VM, SSH key, inbound ports, and connecting. Use when creating the first server.
- [Azure virtual network tutorial for Linux VMs](https://learn.microsoft.com/azure/virtual-machines/linux/tutorial-virtual-network)
  Explains public IPs, virtual networks, and Network Security Groups. Use when checking which traffic reaches the VM.
- [Install Docker Engine on Ubuntu](https://docs.docker.com/engine/install/ubuntu/)
  Docker's maintained Ubuntu installation steps. Use to install the engine and Compose plugin on the VM.
- [Docker Compose production guidance](https://docs.docker.com/compose/how-tos/production/)
  Official production considerations for Compose. Use when changing deployment configuration and lifecycle commands.
- [Integrate Azure DNS with Azure resources](https://learn.microsoft.com/azure/dns/dns-custom-domain)
  Shows when a static public IP needs an A record and how to verify DNS resolution.
- [Node.js downloads](https://nodejs.org/en/download)
  Official Node.js release page. Use to install a supported runtime before building the Vite frontend.
- [Caddy installation](https://caddyserver.com/docs/install)
  Official package instructions for installing Caddy as a system service on Ubuntu.
- [Docker Linux post-installation steps](https://docs.docker.com/engine/install/linux-postinstall/)
  Explains how Docker socket access works and why membership in the Docker group grants root-level privileges.
- [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https)
  Official requirements and behavior for automatically provisioning HTTPS certificates.

## Wisdom (Communities)

- [Microsoft Q&A: Azure Virtual Machines](https://learn.microsoft.com/answers/tags/137/azure-virtual-machines)
  Microsoft-hosted questions and answers for Azure VM issues. Use when a portal or networking behavior differs from the guide.

## Gaps

- Production OIDC discovery, client registration, callback URL, and API audience values must match the selected identity provider before sign-in can work.
- The repository has no complete deployment recipe that includes a web server, TLS termination, database migrations, initial tenant creation, and backups. The deployment guide in `docs/` supplies the manual path and calls out remaining validation.
