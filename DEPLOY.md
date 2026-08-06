# 阿里云服务器部署指南

适用于：Ubuntu 24.04 / 2核2G / ECS 通用型

## 准备工作

1. 服务器已创建并运行中，记下公网 IP（例如 `101.133.166.23`）
2. 你有 root 密码或 SSH 密钥
3. 你的代码已经推到 GitHub（或者你会用 scp 上传）

---

## 第一步：放行安全组端口

在阿里云控制台 → 你的服务器 → **安全组** → **配置规则** → **入方向**，添加：

| 协议 | 端口 | 来源 | 用途 |
|---|---|---|---|
| TCP | 22 | 0.0.0.0/0 | SSH 远程登录 |
| TCP | 80 | 0.0.0.0/0 | HTTP 网站访问 |
| TCP | 443 | 0.0.0.0/0 | HTTPS（配域名后用） |
| TCP | 3000 | 0.0.0.0/0 | Next.js 应用（先用 IP 直接访问时） |

> 注意：22 端口如果只你自己用，建议来源设为你的 IP，更安全。

---

## 第二步：登录服务器

在阿里云控制台点 **"远程连接"** → 选择 **"Workbench"** 或 **VNC**，用 root 账号登录。

或者在你本地 PowerShell 里：
```bash
ssh root@你的公网IP
```

---

## 第三步：安装 Node.js 和 pnpm

依次执行以下命令（一行一行粘，回车执行）：

```bash
# 更新系统软件包
apt update && apt upgrade -y

# 安装 Node.js 20（LTS 长期支持版）
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt install -y nodejs

# 安装 pnpm
npm install -g pnpm

# 验证安装（输出版本号就说明装好了）
node -v
pnpm -v
```

---

## 第四步：上传代码

### 方式 A：从 GitHub 拉取（推荐）

如果你的代码在 GitHub 上：

```bash
# 装 git
apt install -y git

# 克隆代码（换成你自己的仓库地址）
cd /opt
git clone https://github.com/你的用户名/你的仓库名.git shadow-reading
cd shadow-reading/shadow-reading-main
```

### 方式 B：本地上传 zip

1. 在本地把 `shadow-reading-main` 文件夹打成 zip（**不要包含 node_modules、.next、data**）
2. 在阿里云控制台用 **文件管理** 上传 zip 到服务器
3. 解压：
```bash
apt install -y unzip
cd /opt
unzip /root/你上传的文件名.zip -d shadow-reading
cd shadow-reading/shadow-reading-main
```

---

## 第五步：配置环境变量

```bash
# 创建环境变量文件
nano .env.local
```

打开编辑器后，粘贴以下内容（换成你自己的 key 和密码）：

```
DASHSCOPE_API_KEY=你的阿里云百炼APIKey
ACCESS_PASSWORD=你设置的访问密码
SERVER_SECRET=随便填一串随机字符，越长越安全
```

按 `Ctrl+O` 保存，回车确认文件名，再按 `Ctrl+X` 退出。

> 注意：
> - `ACCESS_PASSWORD` 不设置的话，登录功能不启用，任何人都能访问
> - 密码建议用字母+数字+符号组合，别用"词+年份"这种好猜的
> - **`SERVER_SECRET` 必须设置**（如果设置了 ACCESS_PASSWORD），用于签名 token，建议填 32 位以上随机字符
> - `SERVER_SECRET` 改了会导致所有已登录用户失效，需要重新登录
> - 生成随机密钥的方法：`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

---

## 第六步：安装依赖并构建

```bash
# 安装依赖
pnpm install

# 构建生产版本
NODE_OPTIONS="--max-old-space-size=2048" pnpm build
```

构建需要几分钟，看到输出路由列表就成功了。

---

## 第七步：安装 pm2 让程序常驻运行

```bash
# 安装 pm2（进程管理器，关闭终端程序也不会停）
npm install -g pm2

# 启动应用
pm2 start "node --max-old-space-size=2048 node_modules/next/dist/bin/next start -p 3000" --name shadow-reading

# 保存当前进程列表，服务器重启后自动恢复
pm2 save

# 设置开机自启（执行后会输出一行命令，复制粘贴执行即可）
pm2 startup
```

---

## 第八步：验证访问

浏览器打开：
```
http://你的公网IP:3000
```

如果能看到登录页，输入你设置的密码，能进去就说明部署成功了！

---

## 常用维护命令

```bash
# 查看运行状态
pm2 status

# 查看日志
pm2 logs shadow-reading

# 重启应用
pm2 restart shadow-reading

# 停止应用
pm2 stop shadow-reading
```

---

## 更新代码（以后有新版本时）

```bash
cd /opt/shadow-reading/shadow-reading-main

# 拉取最新代码
git pull

# 重新构建
pnpm install
NODE_OPTIONS="--max-old-space-size=2048" pnpm build

# 重启应用
pm2 restart shadow-reading
```

---

## 进阶：配域名和 HTTPS（可选）

如果你有域名，想让别人通过域名访问（更正式）：

1. 在域名服务商处把域名解析到你的公网 IP
2. 安装 Nginx 做反向代理（把 80 端口转到 3000）
3. 用 certbot 申请免费 SSL 证书（HTTPS）

这步等你基础跑通后再做也不迟。

---

## 费用控制提醒

你的服务器是"无固定流量"按流量计费（约 0.8 元/GB），注意：

1. 在阿里云控制台设置 **消费告警**（预算与成本 → 消费预警），设个每月上限
2. 应用已限制单文件最大 1 GB，避免超大视频
3. 视频存多了占磁盘空间，40GB 系统盘注意清理不用的视频
