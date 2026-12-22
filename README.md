# Casa Vila dos Corais

Site de reservas (`/`) e painel de gestão (`/painel`) no mesmo sistema.

- **Site:** fotos, vídeo, datas livres, preço na hora e pedido de reserva.
- **Hóspede (`/reserva/...`):** link próprio para acompanhar, pagar por PIX, ler e assinar o contrato.
- **Painel:** reservas, hóspedes, pagamentos, preços, contrato, fotos e textos do site.
- **Calendários:** importa e exporta iCal (Airbnb, Booking, Vrbo, Google Agenda).

## No Render
- Build: `pip install -r requirements.txt`
- Start: `gunicorn app:app --workers 1 --threads 8 --timeout 60`
- Primeiro acesso: a senha provisória aparece uma vez em Logs. Ou defina `ADMIN_PASSWORD` antes do primeiro início.
- Guarde os dados com um disco em `/var/data`. Sem isso, o Render apaga tudo a cada reinício.
- O sistema usa `/var/data/casa.db`. No primeiro início ele copia os dados do banco do sistema antigo (`DATABASE_URL` ou `/var/data/app.db`), que fica intacto.
- O código antigo está na branch `sistema-antigo`.
