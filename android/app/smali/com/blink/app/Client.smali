.class public Lcom/blink/app/Client;
.super Landroid/webkit/WebViewClient;

.field public a:Lcom/blink/app/MainActivity;

.method public constructor <init>(Lcom/blink/app/MainActivity;)V
    .locals 0
    invoke-direct {p0}, Landroid/webkit/WebViewClient;-><init>()V
    iput-object p1, p0, Lcom/blink/app/Client;->a:Lcom/blink/app/MainActivity;
    return-void
.end method

.method public static mime(Ljava/lang/String;)Ljava/lang/String;
    .locals 2
    const-string v0, ".html"
    invoke-virtual {p0, v0}, Ljava/lang/String;->endsWith(Ljava/lang/String;)Z
    move-result v1
    if-eqz v1, :n0
    const-string v0, "text/html"
    return-object v0
    :n0
    const-string v0, ".js"
    invoke-virtual {p0, v0}, Ljava/lang/String;->endsWith(Ljava/lang/String;)Z
    move-result v1
    if-eqz v1, :n1
    const-string v0, "application/javascript"
    return-object v0
    :n1
    const-string v0, ".json"
    invoke-virtual {p0, v0}, Ljava/lang/String;->endsWith(Ljava/lang/String;)Z
    move-result v1
    if-eqz v1, :n2
    const-string v0, "application/json"
    return-object v0
    :n2
    const-string v0, ".woff2"
    invoke-virtual {p0, v0}, Ljava/lang/String;->endsWith(Ljava/lang/String;)Z
    move-result v1
    if-eqz v1, :n3
    const-string v0, "font/woff2"
    return-object v0
    :n3
    const-string v0, ".png"
    invoke-virtual {p0, v0}, Ljava/lang/String;->endsWith(Ljava/lang/String;)Z
    move-result v1
    if-eqz v1, :n4
    const-string v0, "image/png"
    return-object v0
    :n4
    const-string v0, ".jpg"
    invoke-virtual {p0, v0}, Ljava/lang/String;->endsWith(Ljava/lang/String;)Z
    move-result v1
    if-eqz v1, :n5
    const-string v0, "image/jpeg"
    return-object v0
    :n5
    const-string v0, ".css"
    invoke-virtual {p0, v0}, Ljava/lang/String;->endsWith(Ljava/lang/String;)Z
    move-result v1
    if-eqz v1, :n6
    const-string v0, "text/css"
    return-object v0
    :n6
    const-string v0, "application/octet-stream"
    return-object v0
.end method

.method public shouldInterceptRequest(Landroid/webkit/WebView;Landroid/webkit/WebResourceRequest;)Landroid/webkit/WebResourceResponse;
    .locals 5
    invoke-interface {p2}, Landroid/webkit/WebResourceRequest;->getUrl()Landroid/net/Uri;
    move-result-object v0
    invoke-virtual {v0}, Landroid/net/Uri;->getHost()Ljava/lang/String;
    move-result-object v1
    const-string v2, "appassets.androidplatform.net"
    invoke-virtual {v2, v1}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z
    move-result v2
    if-eqz v2, :none
    invoke-virtual {v0}, Landroid/net/Uri;->getPath()Ljava/lang/String;
    move-result-object v1
    const/4 v2, 0x1
    invoke-virtual {v1, v2}, Ljava/lang/String;->substring(I)Ljava/lang/String;
    move-result-object v1
    :try_start_0
    iget-object v2, p0, Lcom/blink/app/Client;->a:Lcom/blink/app/MainActivity;
    invoke-virtual {v2}, Lcom/blink/app/MainActivity;->getAssets()Landroid/content/res/AssetManager;
    move-result-object v2
    invoke-virtual {v2, v1}, Landroid/content/res/AssetManager;->open(Ljava/lang/String;)Ljava/io/InputStream;
    move-result-object v3
    :try_end_0
    .catch Ljava/io/IOException; {:try_start_0 .. :try_end_0} :none
    invoke-static {v1}, Lcom/blink/app/Client;->mime(Ljava/lang/String;)Ljava/lang/String;
    move-result-object v2
    const-string v0, "utf-8"
    new-instance v4, Landroid/webkit/WebResourceResponse;
    invoke-direct {v4, v2, v0, v3}, Landroid/webkit/WebResourceResponse;-><init>(Ljava/lang/String;Ljava/lang/String;Ljava/io/InputStream;)V
    return-object v4
    :none
    const/4 v0, 0x0
    return-object v0
.end method

.method public shouldOverrideUrlLoading(Landroid/webkit/WebView;Landroid/webkit/WebResourceRequest;)Z
    .locals 3
    invoke-interface {p2}, Landroid/webkit/WebResourceRequest;->getUrl()Landroid/net/Uri;
    move-result-object v0
    invoke-virtual {v0}, Landroid/net/Uri;->getHost()Ljava/lang/String;
    move-result-object v1
    const-string v2, "appassets.androidplatform.net"
    invoke-virtual {v2, v1}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z
    move-result v2
    if-nez v2, :inapp
    const-string v2, "teja-bot5.github.io"
    invoke-virtual {v2, v1}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z
    move-result v2
    if-eqz v2, :ext
    :inapp
    const/4 v2, 0x0
    return v2
    :ext
    invoke-virtual {v0}, Landroid/net/Uri;->toString()Ljava/lang/String;
    move-result-object v0
    iget-object v1, p0, Lcom/blink/app/Client;->a:Lcom/blink/app/MainActivity;
    invoke-virtual {v1, v0}, Lcom/blink/app/MainActivity;->openExternal(Ljava/lang/String;)V
    const/4 v2, 0x1
    return v2
.end method

.method public onReceivedError(Landroid/webkit/WebView;Landroid/webkit/WebResourceRequest;Landroid/webkit/WebResourceError;)V
    .locals 1
    invoke-interface {p2}, Landroid/webkit/WebResourceRequest;->isForMainFrame()Z
    move-result v0
    if-eqz v0, :skip
    iget-object v0, p0, Lcom/blink/app/Client;->a:Lcom/blink/app/MainActivity;
    invoke-virtual {v0}, Lcom/blink/app/MainActivity;->fallback()V
    :skip
    return-void
.end method

.method public onReceivedHttpError(Landroid/webkit/WebView;Landroid/webkit/WebResourceRequest;Landroid/webkit/WebResourceResponse;)V
    .locals 1
    invoke-interface {p2}, Landroid/webkit/WebResourceRequest;->isForMainFrame()Z
    move-result v0
    if-eqz v0, :skip
    iget-object v0, p0, Lcom/blink/app/Client;->a:Lcom/blink/app/MainActivity;
    invoke-virtual {v0}, Lcom/blink/app/MainActivity;->fallback()V
    :skip
    return-void
.end method
