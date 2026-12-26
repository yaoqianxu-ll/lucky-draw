FROM python:3.12-slim

WORKDIR /app

# 纯标准库实现，无需 pip install
COPY server/app.py /app/app.py
COPY static /app/static

ENV DATA_DIR=/app/data \
    STATIC_DIR=/app/static \
    PORT=8091 \
    TZ=Asia/Shanghai

RUN mkdir -p /app/data

EXPOSE 8091

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8091/api/pool', timeout=3).status==200 else 1)"

CMD ["python", "app.py"]
