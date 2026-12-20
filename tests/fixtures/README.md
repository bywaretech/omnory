# PDF sintético protegido

`password.pdf` contém uma página branca, sem dados de terceiros. Foi gerado com pypdf 6.21.4 para testar leitura de arquivos legados protegidos por senha. Senha de teste pública: `leitura-local`.

Reprodução em um ambiente Python isolado com `pypdf==6.21.4`:

```python
from pypdf import PdfWriter

writer = PdfWriter()
writer.add_blank_page(width=612, height=792)
writer.encrypt("leitura-local", algorithm="RC4-128")
with open("password.pdf", "wb") as file:
    writer.write(file)
```

A cifra do fixture serve apenas à compatibilidade de leitura do formato PDF. O cofre Omnory usa seu próprio contrato AEAD/Argon2id; não cria PDFs com esta cifra.
