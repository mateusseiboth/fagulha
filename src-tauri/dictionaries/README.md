# Dicionário pt_BR do corretor

VERO (Verificador Ortográfico Livre), o dicionário pt_BR do LibreOffice, tirado do pacote
`hunspell-pt` do Fedora. Licença no `COPYING` (LGPL-3.0 ou MPL-1.1).

O `.aff` do Fedora vem em ISO-8859-1 e o `.dic` em UTF-8: misturados assim, o próprio Hunspell
rejeita "estar" e "obrigado". Aqui o `.aff` foi convertido para UTF-8, com `SET UTF-8` e
`FLAG UTF-8`:

```bash
iconv -f ISO-8859-1 -t UTF-8 /usr/share/hunspell/pt_BR.aff \
  | sed '1s/^SET ISO8859-1/SET UTF-8\nFLAG UTF-8/' > pt_BR.aff
cp /usr/share/hunspell/pt_BR.dic pt_BR.dic
```
