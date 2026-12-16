.class public Lcom/blink/app/MainActivity;
.super Landroid/app/Activity;

.field public wv:Landroid/webkit/WebView;
.field public loaded:Z
.field public fellBack:Z

.method public constructor <init>()V
    .locals 0
    invoke-direct {p0}, Landroid/app/Activity;-><init>()V
    return-void
.end method

.method protected onCreate(Landroid/os/Bundle;)V
    .locals 4
    invoke-super {p0, p1}, Landroid/app/Activity;->onCreate(Landroid/os/Bundle;)V
    invoke-virtual {p0}, Lcom/blink/app/MainActivity;->getWindow()Landroid/view/Window;
    move-result-object v0
    const/16 v1, 0x480
    invoke-virtual {v0, v1}, Landroid/view/Window;->addFlags(I)V
    new-instance v0, Landroid/webkit/WebView;
    invoke-direct {v0, p0}, Landroid/webkit/WebView;-><init>(Landroid/content/Context;)V
    iput-object v0, p0, Lcom/blink/app/MainActivity;->wv:Landroid/webkit/WebView;
    invoke-virtual {v0}, Landroid/webkit/WebView;->getSettings()Landroid/webkit/WebSettings;
    move-result-object v1
    const/4 v2, 0x1
    invoke-virtual {v1, v2}, Landroid/webkit/WebSettings;->setJavaScriptEnabled(Z)V
    invoke-virtual {v1, v2}, Landroid/webkit/WebSettings;->setDomStorageEnabled(Z)V
    const/4 v2, 0x0
    invoke-virtual {v1, v2}, Landroid/webkit/WebSettings;->setMediaPlaybackRequiresUserGesture(Z)V
    const/4 v2, 0x2
    invoke-virtual {v1, v2}, Landroid/webkit/WebSettings;->setCacheMode(I)V
    const/high16 v2, -0x1000000
    invoke-virtual {v0, v2}, Landroid/webkit/WebView;->setBackgroundColor(I)V
    new-instance v1, Lcom/blink/app/Chrome;
    invoke-direct {v1, p0}, Lcom/blink/app/Chrome;-><init>(Lcom/blink/app/MainActivity;)V
    invoke-virtual {v0, v1}, Landroid/webkit/WebView;->setWebChromeClient(Landroid/webkit/WebChromeClient;)V
    new-instance v1, Lcom/blink/app/Client;
    invoke-direct {v1, p0}, Lcom/blink/app/Client;-><init>(Lcom/blink/app/MainActivity;)V
    invoke-virtual {v0, v1}, Landroid/webkit/WebView;->setWebViewClient(Landroid/webkit/WebViewClient;)V
    new-instance v1, Lcom/blink/app/Bridge;
    invoke-direct {v1, p0}, Lcom/blink/app/Bridge;-><init>(Lcom/blink/app/MainActivity;)V
    const-string v2, "BlinkNative"
    invoke-virtual {v0, v1, v2}, Landroid/webkit/WebView;->addJavascriptInterface(Ljava/lang/Object;Ljava/lang/String;)V
    invoke-virtual {p0, v0}, Lcom/blink/app/MainActivity;->setContentView(Landroid/view/View;)V
    invoke-virtual {p0}, Lcom/blink/app/MainActivity;->immersive()V
    const-string v1, "android.permission.CAMERA"
    invoke-virtual {p0, v1}, Lcom/blink/app/MainActivity;->checkSelfPermission(Ljava/lang/String;)I
    move-result v2
    if-eqz v2, :granted
    const/4 v2, 0x1
    new-array v3, v2, [Ljava/lang/String;
    const/4 v2, 0x0
    aput-object v1, v3, v2
    const/4 v2, 0x1
    invoke-virtual {p0, v3, v2}, Lcom/blink/app/MainActivity;->requestPermissions([Ljava/lang/String;I)V
    return-void
    :granted
    invoke-virtual {p0}, Lcom/blink/app/MainActivity;->load()V
    return-void
.end method

.method public onRequestPermissionsResult(I[Ljava/lang/String;[I)V
    .locals 0
    invoke-virtual {p0}, Lcom/blink/app/MainActivity;->load()V
    return-void
.end method

.method protected onResume()V
    .locals 0
    invoke-super {p0}, Landroid/app/Activity;->onResume()V
    invoke-virtual {p0}, Lcom/blink/app/MainActivity;->immersive()V
    return-void
.end method

.method public load()V
    .locals 2
    iget-boolean v0, p0, Lcom/blink/app/MainActivity;->loaded:Z
    if-nez v0, :done
    const/4 v0, 0x1
    iput-boolean v0, p0, Lcom/blink/app/MainActivity;->loaded:Z
    iget-object v0, p0, Lcom/blink/app/MainActivity;->wv:Landroid/webkit/WebView;
    const-string v1, "https://teja-bot5.github.io/blink/app/index.html"
    invoke-virtual {v0, v1}, Landroid/webkit/WebView;->loadUrl(Ljava/lang/String;)V
    :done
    return-void
.end method

# the online app is unreachable (offline, or Pages not set up yet): use the copy inside the APK
.method public fallback()V
    .locals 2
    iget-boolean v0, p0, Lcom/blink/app/MainActivity;->fellBack:Z
    if-nez v0, :done
    const/4 v0, 0x1
    iput-boolean v0, p0, Lcom/blink/app/MainActivity;->fellBack:Z
    iget-object v0, p0, Lcom/blink/app/MainActivity;->wv:Landroid/webkit/WebView;
    const-string v1, "https://appassets.androidplatform.net/www/index.html"
    invoke-virtual {v0, v1}, Landroid/webkit/WebView;->loadUrl(Ljava/lang/String;)V
    :done
    return-void
.end method

.method public immersive()V
    .locals 2
    iget-object v0, p0, Lcom/blink/app/MainActivity;->wv:Landroid/webkit/WebView;
    if-eqz v0, :d
    const/16 v1, 0x1706
    invoke-virtual {v0, v1}, Landroid/webkit/WebView;->setSystemUiVisibility(I)V
    :d
    return-void
.end method

.method public openExternal(Ljava/lang/String;)V
    .locals 3
    :try_start_0
    invoke-static {p1}, Landroid/net/Uri;->parse(Ljava/lang/String;)Landroid/net/Uri;
    move-result-object v1
    const-string v2, "android.intent.action.VIEW"
    new-instance v0, Landroid/content/Intent;
    invoke-direct {v0, v2, v1}, Landroid/content/Intent;-><init>(Ljava/lang/String;Landroid/net/Uri;)V
    const/high16 v1, 0x10000000
    invoke-virtual {v0, v1}, Landroid/content/Intent;->addFlags(I)Landroid/content/Intent;
    invoke-virtual {p0, v0}, Lcom/blink/app/MainActivity;->startActivity(Landroid/content/Intent;)V
    :try_end_0
    .catch Ljava/lang/Exception; {:try_start_0 .. :try_end_0} :err
    return-void
    :err
    return-void
.end method
