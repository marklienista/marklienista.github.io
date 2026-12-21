# Entre Escalas — Europa 2026–2027

Site público e instalável para consultar uma versão resumida das paradas de uma viagem pela Europa.

## Segurança

Este projeto **não** armazena números de reserva, documentos, passaportes, ingressos, segredos, localizações de hotéis nem dados financeiros. A parte privada é acessada no Google Drive, que já restringe o acesso a **duas contas autorizadas**. O botão "Acessar com minha conta Google" **redireciona ao Google Drive**: não existe sessão de autenticação dentro do site. Não trate a interface ou a existência do link como controle de acesso; a ACL do Google Drive é o único mecanismo para as informações privadas.

O site público contém apenas informações gerais sobre cidades, passeios e datas, sem horários, itinerários exatos de deslocamento e localizadores.

## Publicação Render

Aplicação estática. Usar ramificação `viagens-franca-2026` do repositório e **Root directory** = `viagens-franca-2026`, **Build command** = `echo "Site estático pronto"`, **Publish directory** = `.`.

## Fonte da verdade

O Google Docs é o roteiro completo e oficial. O site traz um resumo público editado manualmente; ele não possui sincronização automática com o Docs. Alterações críticas da viagem devem ser feitas no Google Docs.

## Uso

Pode ser instalado na tela inicial do navegador por possuir manifesto e service worker. As páginas públicas básicas podem ser consultadas offline após o primeiro acesso; Google Drive e Google Maps exigem conexão.
