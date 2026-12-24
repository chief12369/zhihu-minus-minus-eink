.class public final Lcom/huamu013/ZhihuMinusMinus/EpdCmd;
.super Ljava/lang/Object;
.source "EpdCmd.java"

# interfaces
.implements Ljava/lang/Runnable;


# instance fields
.field private final act:Landroid/app/Activity;

.field private final anim:Ljava/lang/String;


# direct methods
.method constructor <init>(Landroid/app/Activity;Ljava/lang/String;)V
    .locals 2

    invoke-direct {p0}, Ljava/lang/Object;-><init>()V

    iput-object p1, p0, Lcom/huamu013/ZhihuMinusMinus/EpdCmd;->act:Landroid/app/Activity;

    iput-object p2, p0, Lcom/huamu013/ZhihuMinusMinus/EpdCmd;->anim:Ljava/lang/String;

    return-void
.end method


# virtual methods
.method public run()V
    .locals 2

    iget-object v0, p0, Lcom/huamu013/ZhihuMinusMinus/EpdCmd;->act:Landroid/app/Activity;

    iget-object v1, p0, Lcom/huamu013/ZhihuMinusMinus/EpdCmd;->anim:Ljava/lang/String;

    invoke-static {v0, v1}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->handle(Landroid/app/Activity;Ljava/lang/String;)V

    return-void
.end method
