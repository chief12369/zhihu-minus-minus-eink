.class public final Lcom/huamu013/ZhihuMinusMinus/EpdTurn;
.super Ljava/lang/Object;
.source "EpdTurn.java"

# interfaces
.implements Ljava/lang/Runnable;


# static fields
.field private static origDithering:I

.field private static origUpdateType:I

.field private static sActivity:Landroid/app/Activity;

.field private static sLastRaw:Ljava/lang/String;

.field private static volatile sLoader:Ljava/lang/ClassLoader;

.field private static sStarted:Z


# direct methods
.method constructor <init>()V
    .locals 0

    invoke-direct {p0}, Ljava/lang/Object;-><init>()V

    return-void
.end method

.method public static startWatcher(Landroid/app/Activity;)V
    .locals 3

    sput-object p0, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->sActivity:Landroid/app/Activity;

    sget-boolean v0, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->sStarted:Z

    if-eqz v0, :do_start

    return-void

    :do_start
    const-string v0, "EpdTurn"

    const-string v1, "watcher starting"

    invoke-static {v0, v1}, Landroid/util/Log;->d(Ljava/lang/String;Ljava/lang/String;)I

    const/4 v0, 0x1

    sput-boolean v0, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->sStarted:Z

    new-instance v0, Ljava/lang/Thread;

    new-instance v1, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;

    invoke-direct {v1}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;-><init>()V

    const-string v2, "EpdTurnWatcher"

    invoke-direct {v0, v1, v2}, Ljava/lang/Thread;-><init>(Ljava/lang/Runnable;Ljava/lang/String;)V

    const/4 v1, 0x1

    invoke-virtual {v0, v1}, Ljava/lang/Thread;->setDaemon(Z)V

    invoke-virtual {v0}, Ljava/lang/Thread;->start()V

    return-void
.end method

.method public run()V
    .locals 10

    :loop
    :try_start_0
    sget-object v0, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->sActivity:Landroid/app/Activity;

    if-eqz v0, :sleep_fast

    invoke-virtual {v0}, Landroid/app/Activity;->getCacheDir()Ljava/io/File;
    move-result-object v1

    const-string v2, "epd_turn_cmd"

    new-instance v3, Ljava/io/File;
    invoke-direct {v3, v1, v2}, Ljava/io/File;-><init>(Ljava/io/File;Ljava/lang/String;)V

    invoke-virtual {v3}, Ljava/io/File;->exists()Z
    move-result v1


if-eqz v1, :sleep_normal


    invoke-virtual {v3}, Ljava/io/File;->length()J
    move-result-wide v4

    const-wide/16 v6, 0x0

    cmp-long v1, v4, v6
    if-lez v1, :sleep_normal


    new-instance v1, Ljava/io/FileInputStream;
    invoke-direct {v1, v3}, Ljava/io/FileInputStream;-><init>(Ljava/io/File;)V

    const/16 v2, 0x40

    new-array v2, v2, [B

    invoke-virtual {v1, v2}, Ljava/io/FileInputStream;->read([B)I
    move-result v4

    invoke-virtual {v1}, Ljava/io/FileInputStream;->close()V

    if-lez v4, :sleep_normal


    new-instance v1, Ljava/lang/String;
    const/4 v5, 0x0
    const-string v6, "UTF-8"
    invoke-direct {v1, v2, v5, v4, v6}, Ljava/lang/String;-><init>([BIILjava/lang/String;)V

    invoke-virtual {v1}, Ljava/lang/String;->trim()Ljava/lang/String;
    move-result-object v1

    sget-object v2, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->sLastRaw:Ljava/lang/String;

    invoke-virtual {v1, v2}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z
    move-result v2

    if-nez v2, :sleep_normal


    const-string v2, "reset"

    invoke-virtual {v1, v2}, Ljava/lang/String;->startsWith(Ljava/lang/String;)Z
    move-result v3

    if-eqz v3, :try_hr

    goto :parsed

    :try_hr
    const-string v2, "hr"

    invoke-virtual {v1, v2}, Ljava/lang/String;->startsWith(Ljava/lang/String;)Z
    move-result v3

    if-eqz v3, :try_hl

    goto :parsed

    :try_hl
    const-string v2, "hl"

    invoke-virtual {v1, v2}, Ljava/lang/String;->startsWith(Ljava/lang/String;)Z
    move-result v3

    # v3 == 0 才不是 hl，去试 hc；是 hl 则落到 goto :parsed
    if-eqz v3, :try_hc

    goto :parsed

    :try_hc
    const-string v2, "hc"

    invoke-virtual {v1, v2}, Ljava/lang/String;->startsWith(Ljava/lang/String;)Z
    move-result v3

    if-eqz v3, :sleep_normal

    :parsed
    const-string v8, "EpdTurn"

    invoke-static {v8, v1}, Landroid/util/Log;->d(Ljava/lang/String;Ljava/lang/String;)I

    sput-object v1, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->sLastRaw:Ljava/lang/String;

    new-instance v3, Lcom/huamu013/ZhihuMinusMinus/EpdCmd;
    invoke-direct {v3, v0, v2}, Lcom/huamu013/ZhihuMinusMinus/EpdCmd;-><init>(Landroid/app/Activity;Ljava/lang/String;)V

    invoke-virtual {v0, v3}, Landroid/app/Activity;->runOnUiThread(Ljava/lang/Runnable;)V

    goto :sleep_normal

    :sleep_fast

    const-wide/16 v4, 0x32
    invoke-static {v4, v5}, Ljava/lang/Thread;->sleep(J)V
    goto :loop

    :sleep_normal

    const-wide/16 v4, 0xa
    invoke-static {v4, v5}, Ljava/lang/Thread;->sleep(J)V
    :try_end_0
    .catch Ljava/lang/Throwable; {:try_start_0 .. :try_end_0} :catch_0

    goto :loop

    :catch_0
    move-exception v1
    const-string v8, "EpdTurn"

    const-string v9, "watch err"

    invoke-static {v8, v9, v1}, Landroid/util/Log;->e(Ljava/lang/String;Ljava/lang/String;Ljava/lang/Throwable;)I

    :try_start_1
    const-wide/16 v4, 0x32
    invoke-static {v4, v5}, Ljava/lang/Thread;->sleep(J)V
    :try_end_1
    .catch Ljava/lang/Throwable; {:try_start_1 .. :try_end_1} :catch_1
    goto :loop

    :catch_1
    move-exception v1
    goto :loop
.end method

.method private static args0()[Ljava/lang/Object;
    .locals 1

    const/4 v0, 0x0

    new-array v0, v0, [Ljava/lang/Object;

    return-object v0
.end method

.method private static args1(Ljava/lang/Object;)[Ljava/lang/Object;
    .locals 2

    const/4 v0, 0x1

    new-array v0, v0, [Ljava/lang/Object;

    const/4 v1, 0x0

    aput-object p0, v0, v1

    return-object v0
.end method

.method private static args2(Ljava/lang/Object;Ljava/lang/Object;)[Ljava/lang/Object;
    .locals 2

    const/4 v0, 0x2

    new-array v0, v0, [Ljava/lang/Object;

    const/4 v1, 0x0

    aput-object p0, v0, v1

    const/4 v1, 0x1

    aput-object p1, v0, v1

    return-object v0
.end method

.method public static handle(Landroid/app/Activity;Ljava/lang/String;)V
    .locals 14

    :try_start_0
    if-eqz p1, :done

    invoke-virtual {p0}, Landroid/app/Activity;->getWindow()Landroid/view/Window;
    move-result-object v0

    if-eqz v0, :done

    invoke-virtual {v0}, Landroid/view/Window;->getDecorView()Landroid/view/View;
    move-result-object v0

    if-eqz v0, :done

    # load Yota SDK classes from the system SDK apk without <uses-library>
    invoke-static {p0}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->loader(Landroid/content/Context;)Ljava/lang/ClassLoader;
    move-result-object v1

    const-string v7, "com.yotadevices.sdk.Epd"

    invoke-virtual {v1, v7}, Ljava/lang/ClassLoader;->loadClass(Ljava/lang/String;)Ljava/lang/Class;
    move-result-object v2

    const-string v7, "com.yotadevices.sdk.Epd$Animation"

    invoke-virtual {v1, v7}, Ljava/lang/ClassLoader;->loadClass(Ljava/lang/String;)Ljava/lang/Class;
    move-result-object v3

    const-string v7, "com.yotadevices.sdk.EpdUpdateParams"

    invoke-virtual {v1, v7}, Ljava/lang/ClassLoader;->loadClass(Ljava/lang/String;)Ljava/lang/Class;
    move-result-object v4

    const-string v7, "reset"

    invoke-virtual {v7, p1}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z
    move-result v7

    if-eqz v7, :arm

    # ---------- reset: restore the EPD update params overwritten by arm ----------
    const-class v7, Landroid/view/View;

    invoke-static {v7}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->types1(Ljava/lang/Class;)[Ljava/lang/Class;
    move-result-object v7

    invoke-static {v0}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->args1(Ljava/lang/Object;)[Ljava/lang/Object;
    move-result-object v8

    const-string v9, "getEpdUpdateParams"

    invoke-static {v2, v9, v7, v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->invokeStatic(Ljava/lang/Class;Ljava/lang/String;[Ljava/lang/Class;[Ljava/lang/Object;)Ljava/lang/Object;
    move-result-object v5

    if-eqz v5, :done

    # params.setCustomAnimation(null)
    const-class v7, [I

    invoke-static {v7}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->types1(Ljava/lang/Class;)[Ljava/lang/Class;
    move-result-object v7

    const/4 v8, 0x0

    invoke-static {v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->args1(Ljava/lang/Object;)[Ljava/lang/Object;
    move-result-object v8

    const-string v9, "setCustomAnimation"

    invoke-static {v4, v5, v9, v7, v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->invokeVirt(Ljava/lang/Class;Ljava/lang/Object;Ljava/lang/String;[Ljava/lang/Class;[Ljava/lang/Object;)Ljava/lang/Object;

    # params.setUpdateType(0) restore default update params
    const/4 v10, 0x0

    invoke-static {v10}, Ljava/lang/Integer;->valueOf(I)Ljava/lang/Integer;
    move-result-object v8

    invoke-static {v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->args1(Ljava/lang/Object;)[Ljava/lang/Object;
    move-result-object v8

    sget-object v7, Ljava/lang/Integer;->TYPE:Ljava/lang/Class;

    invoke-static {v7}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->types1(Ljava/lang/Class;)[Ljava/lang/Class;
    move-result-object v7

    const-string v9, "setUpdateType"

    invoke-static {v4, v5, v9, v7, v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->invokeVirt(Ljava/lang/Class;Ljava/lang/Object;Ljava/lang/String;[Ljava/lang/Class;[Ljava/lang/Object;)Ljava/lang/Object;

    # params.setDithering(0)
    const/4 v10, 0x0

    invoke-static {v10}, Ljava/lang/Integer;->valueOf(I)Ljava/lang/Integer;
    move-result-object v8

    invoke-static {v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->args1(Ljava/lang/Object;)[Ljava/lang/Object;
    move-result-object v8

    sget-object v7, Ljava/lang/Integer;->TYPE:Ljava/lang/Class;

    invoke-static {v7}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->types1(Ljava/lang/Class;)[Ljava/lang/Class;
    move-result-object v7

    const-string v9, "setDithering"

    invoke-static {v4, v5, v9, v7, v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->invokeVirt(Ljava/lang/Class;Ljava/lang/Object;Ljava/lang/String;[Ljava/lang/Class;[Ljava/lang/Object;)Ljava/lang/Object;

    # Epd.setEpdUpdateParams(decor, params)
    const-class v7, Landroid/view/View;

    invoke-static {v7, v4}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->types2(Ljava/lang/Class;Ljava/lang/Class;)[Ljava/lang/Class;
    move-result-object v7

    invoke-static {v0, v5}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->args2(Ljava/lang/Object;Ljava/lang/Object;)[Ljava/lang/Object;
    move-result-object v8

    const-string v9, "setEpdUpdateParams"

    invoke-static {v2, v9, v7, v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->invokeStatic(Ljava/lang/Class;Ljava/lang/String;[Ljava/lang/Class;[Ljava/lang/Object;)Ljava/lang/Object;

    const-string v7, "EpdTurn"

    const-string v8, "reset ok"

    invoke-static {v7, v8}, Landroid/util/Log;->d(Ljava/lang/String;Ljava/lang/String;)I

    return-void

    :arm
    # ---------- arm: attach Yota EPD page-turn animation frames to the root view ----------
    const-string v7, "hr"

    invoke-virtual {v7, p1}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z
    move-result v7

    if-eqz v7, :check_hl

    # frames = Animation.getAnimationHorizontalRight(activity)
    const-class v7, Landroid/content/Context;

    invoke-static {v7}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->types1(Ljava/lang/Class;)[Ljava/lang/Class;
    move-result-object v7

    invoke-static {p0}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->args1(Ljava/lang/Object;)[Ljava/lang/Object;
    move-result-object v8

    const-string v9, "getAnimationHorizontalRight"

    invoke-static {v3, v9, v7, v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->invokeStatic(Ljava/lang/Class;Ljava/lang/String;[Ljava/lang/Class;[Ljava/lang/Object;)Ljava/lang/Object;
    move-result-object v6

    check-cast v6, [I

    goto :got_frames

    :check_hl
    const-string v7, "hl"

    invoke-virtual {v7, p1}, Ljava/lang/String;->equals(Ljava/lang/Object;)Z
    move-result v7

    if-eqz v7, :anim_hc

    # frames = Animation.getAnimationHorizontalLeft(activity)
    const-class v7, Landroid/content/Context;

    invoke-static {v7}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->types1(Ljava/lang/Class;)[Ljava/lang/Class;
    move-result-object v7

    invoke-static {p0}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->args1(Ljava/lang/Object;)[Ljava/lang/Object;
    move-result-object v8

    const-string v9, "getAnimationHorizontalLeft"

    invoke-static {v3, v9, v7, v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->invokeStatic(Ljava/lang/Class;Ljava/lang/String;[Ljava/lang/Class;[Ljava/lang/Object;)Ljava/lang/Object;
    move-result-object v6

    check-cast v6, [I

    goto :got_frames

    :anim_hc
    # frames = Animation.getAnimationHorizontalClose(activity)：两侧同时向中间合拢
    const-class v7, Landroid/content/Context;

    invoke-static {v7}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->types1(Ljava/lang/Class;)[Ljava/lang/Class;
    move-result-object v7

    invoke-static {p0}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->args1(Ljava/lang/Object;)[Ljava/lang/Object;
    move-result-object v8

    const-string v9, "getAnimationHorizontalClose"

    invoke-static {v3, v9, v7, v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->invokeStatic(Ljava/lang/Class;Ljava/lang/String;[Ljava/lang/Class;[Ljava/lang/Object;)Ljava/lang/Object;
    move-result-object v6

    check-cast v6, [I

    :got_frames
    if-eqz v6, :frames_null

    # params = Epd.getEpdUpdateParams(decor)
    const-class v7, Landroid/view/View;

    invoke-static {v7}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->types1(Ljava/lang/Class;)[Ljava/lang/Class;
    move-result-object v7

    invoke-static {v0}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->args1(Ljava/lang/Object;)[Ljava/lang/Object;
    move-result-object v8

    const-string v9, "getEpdUpdateParams"

    invoke-static {v2, v9, v7, v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->invokeStatic(Ljava/lang/Class;Ljava/lang/String;[Ljava/lang/Class;[Ljava/lang/Object;)Ljava/lang/Object;
    move-result-object v5

    if-eqz v5, :params_null

    # remember original updateType / dithering on the first arm
    invoke-static {}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->types0()[Ljava/lang/Class;
    move-result-object v7

    invoke-static {}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->args0()[Ljava/lang/Object;
    move-result-object v8

    const-string v9, "getCustomAnimation"

    invoke-static {v4, v5, v9, v7, v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->invokeVirt(Ljava/lang/Class;Ljava/lang/Object;Ljava/lang/String;[Ljava/lang/Class;[Ljava/lang/Object;)Ljava/lang/Object;
    move-result-object v10

    if-nez v10, :do_store

    goto :set_params

    :do_store
    invoke-static {}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->types0()[Ljava/lang/Class;
    move-result-object v7

    invoke-static {}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->args0()[Ljava/lang/Object;
    move-result-object v8

    const-string v9, "getUpdateType"

    invoke-static {v4, v5, v9, v7, v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->invokeVirt(Ljava/lang/Class;Ljava/lang/Object;Ljava/lang/String;[Ljava/lang/Class;[Ljava/lang/Object;)Ljava/lang/Object;
    move-result-object v10

    check-cast v10, Ljava/lang/Integer;

    invoke-virtual {v10}, Ljava/lang/Integer;->intValue()I
    move-result v10

    sput v10, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->origUpdateType:I

    invoke-static {}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->types0()[Ljava/lang/Class;
    move-result-object v7

    invoke-static {}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->args0()[Ljava/lang/Object;
    move-result-object v8

    const-string v9, "getDithering"

    invoke-static {v4, v5, v9, v7, v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->invokeVirt(Ljava/lang/Class;Ljava/lang/Object;Ljava/lang/String;[Ljava/lang/Class;[Ljava/lang/Object;)Ljava/lang/Object;
    move-result-object v10

    check-cast v10, Ljava/lang/Integer;

    invoke-virtual {v10}, Ljava/lang/Integer;->intValue()I
    move-result v10

    sput v10, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->origDithering:I

    :set_params
    # params.setUpdateType(4)
    const/4 v10, 0x4

    invoke-static {v10}, Ljava/lang/Integer;->valueOf(I)Ljava/lang/Integer;
    move-result-object v8

    invoke-static {v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->args1(Ljava/lang/Object;)[Ljava/lang/Object;
    move-result-object v8

    sget-object v7, Ljava/lang/Integer;->TYPE:Ljava/lang/Class;

    invoke-static {v7}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->types1(Ljava/lang/Class;)[Ljava/lang/Class;
    move-result-object v7

    const-string v9, "setUpdateType"

    invoke-static {v4, v5, v9, v7, v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->invokeVirt(Ljava/lang/Class;Ljava/lang/Object;Ljava/lang/String;[Ljava/lang/Class;[Ljava/lang/Object;)Ljava/lang/Object;

    # params.setDithering(1)
    const/4 v10, 0x1

    invoke-static {v10}, Ljava/lang/Integer;->valueOf(I)Ljava/lang/Integer;
    move-result-object v8

    invoke-static {v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->args1(Ljava/lang/Object;)[Ljava/lang/Object;
    move-result-object v8

    sget-object v7, Ljava/lang/Integer;->TYPE:Ljava/lang/Class;

    invoke-static {v7}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->types1(Ljava/lang/Class;)[Ljava/lang/Class;
    move-result-object v7

    const-string v9, "setDithering"

    invoke-static {v4, v5, v9, v7, v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->invokeVirt(Ljava/lang/Class;Ljava/lang/Object;Ljava/lang/String;[Ljava/lang/Class;[Ljava/lang/Object;)Ljava/lang/Object;

    # params.setCustomAnimation(frames)
    const-class v7, [I

    invoke-static {v7}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->types1(Ljava/lang/Class;)[Ljava/lang/Class;
    move-result-object v7

    invoke-static {v6}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->args1(Ljava/lang/Object;)[Ljava/lang/Object;
    move-result-object v8

    const-string v9, "setCustomAnimation"

    invoke-static {v4, v5, v9, v7, v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->invokeVirt(Ljava/lang/Class;Ljava/lang/Object;Ljava/lang/String;[Ljava/lang/Class;[Ljava/lang/Object;)Ljava/lang/Object;

    # Epd.setEpdUpdateParams(decor, params)
    const-class v7, Landroid/view/View;

    invoke-static {v7, v4}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->types2(Ljava/lang/Class;Ljava/lang/Class;)[Ljava/lang/Class;
    move-result-object v7

    invoke-static {v0, v5}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->args2(Ljava/lang/Object;Ljava/lang/Object;)[Ljava/lang/Object;
    move-result-object v8

    const-string v9, "setEpdUpdateParams"

    invoke-static {v2, v9, v7, v8}, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->invokeStatic(Ljava/lang/Class;Ljava/lang/String;[Ljava/lang/Class;[Ljava/lang/Object;)Ljava/lang/Object;

    # 新页此刻已经显示：invalidate 触发一次整屏刷新，EPD 控制器按动画帧播放负片幕布
    invoke-virtual {v0}, Landroid/view/View;->invalidate()V

    # 单次生效：invalidate 的整屏刷新在下一两帧内提交给 EPD 控制器，
    # 尽快（约 64ms）复位参数，缩小窗口，避免随后的重绘再播一次负片
    new-instance v11, Lcom/huamu013/ZhihuMinusMinus/EpdCmd;

    const-string v12, "reset"

    invoke-direct {v11, p0, v12}, Lcom/huamu013/ZhihuMinusMinus/EpdCmd;-><init>(Landroid/app/Activity;Ljava/lang/String;)V

    const-wide/16 v12, 0x40

    invoke-virtual {v0, v11, v12, v13}, Landroid/view/View;->postDelayed(Ljava/lang/Runnable;J)Z

    new-instance v7, Ljava/lang/StringBuilder;

    invoke-direct {v7}, Ljava/lang/StringBuilder;-><init>()V

    const-string v8, "armed "

    invoke-virtual {v7, v8}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    invoke-virtual {v7, p1}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    const-string v8, " frames="

    invoke-virtual {v7, v8}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    array-length v8, v6

    invoke-virtual {v7, v8}, Ljava/lang/StringBuilder;->append(I)Ljava/lang/StringBuilder;

    invoke-virtual {v7}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;
    move-result-object v7

    const-string v8, "EpdTurn"

    invoke-static {v8, v7}, Landroid/util/Log;->d(Ljava/lang/String;Ljava/lang/String;)I

    return-void

    :frames_null
    const-string v7, "EpdTurn"

    const-string v8, "frames null"

    invoke-static {v7, v8}, Landroid/util/Log;->d(Ljava/lang/String;Ljava/lang/String;)I

    return-void

    :params_null
    const-string v7, "EpdTurn"

    const-string v8, "params null"

    invoke-static {v7, v8}, Landroid/util/Log;->d(Ljava/lang/String;Ljava/lang/String;)I

    :done
    return-void
    :try_end_0
    .catch Ljava/lang/Throwable; {:try_start_0 .. :try_end_0} :catch_0

    :catch_0
    move-exception v0

    const-string v1, "EpdTurn"

    new-instance v2, Ljava/lang/StringBuilder;

    invoke-direct {v2}, Ljava/lang/StringBuilder;-><init>()V

    const-string v3, "fail: "

    invoke-virtual {v2, v3}, Ljava/lang/StringBuilder;->append(Ljava/lang/String;)Ljava/lang/StringBuilder;

    invoke-virtual {v2, v0}, Ljava/lang/StringBuilder;->append(Ljava/lang/Object;)Ljava/lang/StringBuilder;

    invoke-virtual {v2}, Ljava/lang/StringBuilder;->toString()Ljava/lang/String;
    move-result-object v2

    invoke-static {v1, v2}, Landroid/util/Log;->e(Ljava/lang/String;Ljava/lang/String;)I

    return-void
.end method

.method private static invokeStatic(Ljava/lang/Class;Ljava/lang/String;[Ljava/lang/Class;[Ljava/lang/Object;)Ljava/lang/Object;
    .locals 2

    invoke-virtual {p0, p1, p2}, Ljava/lang/Class;->getMethod(Ljava/lang/String;[Ljava/lang/Class;)Ljava/lang/reflect/Method;
    move-result-object v0

    const/4 v1, 0x0

    invoke-virtual {v0, v1, p3}, Ljava/lang/reflect/Method;->invoke(Ljava/lang/Object;[Ljava/lang/Object;)Ljava/lang/Object;
    move-result-object v0

    return-object v0
.end method

.method private static invokeVirt(Ljava/lang/Class;Ljava/lang/Object;Ljava/lang/String;[Ljava/lang/Class;[Ljava/lang/Object;)Ljava/lang/Object;
    .locals 2

    invoke-virtual {p0, p2, p3}, Ljava/lang/Class;->getMethod(Ljava/lang/String;[Ljava/lang/Class;)Ljava/lang/reflect/Method;
    move-result-object v0

    invoke-virtual {v0, p1, p4}, Ljava/lang/reflect/Method;->invoke(Ljava/lang/Object;[Ljava/lang/Object;)Ljava/lang/Object;
    move-result-object v0

    return-object v0
.end method

.method private static loader(Landroid/content/Context;)Ljava/lang/ClassLoader;
    .locals 5

    sget-object v0, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->sLoader:Ljava/lang/ClassLoader;

    if-nez v0, :have

    new-instance v0, Ldalvik/system/DexClassLoader;

    const-string v1, "/system/priv-app/YotaDevicesSDK/YotaDevicesSDK.apk"

    invoke-virtual {p0}, Landroid/content/Context;->getCacheDir()Ljava/io/File;
    move-result-object v2

    invoke-virtual {v2}, Ljava/io/File;->getAbsolutePath()Ljava/lang/String;
    move-result-object v2

    const/4 v3, 0x0

    const-class v4, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;

    invoke-virtual {v4}, Ljava/lang/Class;->getClassLoader()Ljava/lang/ClassLoader;
    move-result-object v4

    invoke-direct {v0, v1, v2, v3, v4}, Ldalvik/system/DexClassLoader;-><init>(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/ClassLoader;)V

    sput-object v0, Lcom/huamu013/ZhihuMinusMinus/EpdTurn;->sLoader:Ljava/lang/ClassLoader;

    :have
    return-object v0
.end method

.method private static types0()[Ljava/lang/Class;
    .locals 1

    const/4 v0, 0x0

    new-array v0, v0, [Ljava/lang/Class;

    return-object v0
.end method

.method private static types1(Ljava/lang/Class;)[Ljava/lang/Class;
    .locals 2

    const/4 v0, 0x1

    new-array v0, v0, [Ljava/lang/Class;

    const/4 v1, 0x0

    aput-object p0, v0, v1

    return-object v0
.end method

.method private static types2(Ljava/lang/Class;Ljava/lang/Class;)[Ljava/lang/Class;
    .locals 2

    const/4 v0, 0x2

    new-array v0, v0, [Ljava/lang/Class;

    const/4 v1, 0x0

    aput-object p0, v0, v1

    const/4 v1, 0x1

    aput-object p1, v0, v1

    return-object v0
.end method
