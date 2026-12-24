# Cast on Oracle Cloud Always Free

This deployment keeps the existing Express + Socket.IO server intact. It does not rewrite Cast or change the current Render service.

## Before creating the VM
1. Create an Oracle Cloud account and open the OCI Console.
2. Create an Ubuntu 24.04 ARM VM using an **Always Free eligible** shape (for example VM.Standard.A1.Flex, if capacity is available).
3. Use the cloud-init file in this folder as the instance's user data: `oracle-cloud-init.yaml`.
4. In the VM's VCN/subnet security rules, add an **ingress TCP rule for port 3000** from your intended client IP range. For a temporary first test, use your home public IP rather than opening it to the whole internet.
5. Keep the SSH private key safe.

## First connection test
After cloud-init finishes, find the VM's public IP and open:

- `http://PUBLIC_IP:3000/health`
- `http://PUBLIC_IP:3000/`
- `http://PUBLIC_IP:3000/viewer.html`

The health endpoint should return JSON with `ok: true`.

## Important
- Do not switch the public Cast links away from Render until the VM is confirmed healthy and both the controller and viewer connect.
- The VM uses its boot volume for uploaded Christmas songs and music. Back up `Cast/uploads/` before rebuilding or deleting the instance.
- Oracle Always Free is not unlimited hosting. It has eligibility, capacity, compute, storage and network limits; availability of free ARM capacity varies by region.
- Port 3000 is for initial testing only. Before exposing the service publicly, add HTTPS (for example with Caddy and a domain) and review access controls for the upload and controller endpoints.
- The cloud-init script clones the default branch of the public GitHub repository at VM creation time. Recreate/redeploy the service after future code changes.

## Troubleshooting
Run these on the VM over SSH:

```bash
sudo cloud-init status --long
sudo systemctl status cast --no-pager
sudo journalctl -u cast -n 100 --no-pager
curl -i http://127.0.0.1:3000/health
```
