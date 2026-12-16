.class public Lcom/blink/app/Bridge;
.super Ljava/lang/Object;

.field public a:Lcom/blink/app/MainActivity;

.method public constructor <init>(Lcom/blink/app/MainActivity;)V
    .locals 0
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V
    iput-object p1, p0, Lcom/blink/app/Bridge;->a:Lcom/blink/app/MainActivity;
    return-void
.end method

.method public open(Ljava/lang/String;)V
    .locals 1
    .annotation runtime Landroid/webkit/JavascriptInterface;
    .end annotation
    iget-object v0, p0, Lcom/blink/app/Bridge;->a:Lcom/blink/app/MainActivity;
    invoke-virtual {v0, p1}, Lcom/blink/app/MainActivity;->openExternal(Ljava/lang/String;)V
    return-void
.end method
